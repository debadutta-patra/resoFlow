/**
 * Structure 3D Viewer using Mol* (molstar) - headless putty viewer.
 *
 * Uses the Mol* 5.x headless plugin API:
 *   new PluginContext(spec) -> init() -> mountAsync(element)
 *
 * Per-residue metrics from `mappedResidues` drive a custom colour theme and a
 * custom size theme on a putty representation, so width/colour follow the NMR
 * value that is currently selected.
 */

import React, { useEffect, useRef, useState, useContext } from 'react';
import { PluginContext } from 'molstar/lib/mol-plugin/context.js';
import { DefaultPluginSpec } from 'molstar/lib/mol-plugin/spec.js';
import { StructureProperties, StructureElement, Unit } from 'molstar/lib/mol-model/structure.js';
import { Color } from 'molstar/lib/mol-util/color/index.js';
import type { Location } from 'molstar/lib/mol-model/location.js';
import {
  computeValueRange,
  getColorForValue,
  PALETTES,
  type MappedResidue,
  type PaletteName,
  type ViewerSettings,
} from '../../lib/structureViewer';
import api from '../../services/api';
import { ThemeContext } from '../../context/ThemeContext';

/** Imperative API the parent can use for a client-side PNG snapshot. */
export interface Structure3DHandle {
  exportPNG: () => Promise<Blob | null>;
}

interface Structure3DProps {
  structureFileUrl: string;
  mappedResidues: MappedResidue[];
  settings: ViewerSettings;
  onResidueHover?: (residue: MappedResidue | null) => void;
  onResidueClick?: (residue: MappedResidue | null) => void;
  highlightedResidue?: MappedResidue | null;
  selectedResidue?: MappedResidue | null;
  /** Called once the viewer is mounted so the parent can request snapshots. */
  onReady?: (handle: Structure3DHandle) => void;
}

const COLOR_THEME_NAME = 'resoflow-metric';
const SIZE_THEME_NAME = 'resoflow-metric';

const NO_DATA_COLOR = Color(0xbbbbbb);
const NO_DATA_SIZE = 0.15;

function structureFormat(url: string): 'pdb' | 'mmcif' {
  const lower = url.toLowerCase();
  if (lower.endsWith('.cif') || lower.endsWith('.mmcif') || lower.endsWith('.bcif')) {
    return 'mmcif';
  }
  return 'pdb';
}

/** Build a lookup keyed by chain + residue number (auth and label ids). */
function buildResidueIndex(residues: MappedResidue[]): Map<string, MappedResidue> {
  const map = new Map<string, MappedResidue>();
  for (const residue of residues) {
    map.set(`${residue.chain}|${residue.struct_res_num}`, residue);
  }
  return map;
}

function residueKeys(location: Location): string[] {
  try {
    if (!StructureElement.Location.is(location)) return [];
    const unit = location.unit;
    if (!Unit.isAtomic(unit)) return [];
    const authChain = StructureProperties.chain.auth_asym_id(location);
    const labelChain = StructureProperties.chain.label_asym_id(location);
    const authSeq = StructureProperties.residue.auth_seq_id(location);
    const labelSeq = StructureProperties.residue.label_seq_id(location);
    const keys = new Set<string>();
    for (const chain of [authChain, labelChain]) {
      for (const seq of [authSeq, labelSeq]) {
        if (chain !== undefined && seq !== undefined && !Number.isNaN(seq)) {
          keys.add(`${chain}|${seq}`);
        }
      }
    }
    return [...keys];
  } catch {
    return [];
  }
}

function normalizedFor(
  residue: MappedResidue,
  settings: ViewerSettings,
  range: { min: number; max: number }
): number {
  const value = residue.value ?? 0;
  const useAbs = settings.use_abs_for_thickness;
  const v = useAbs ? Math.abs(value) : value;

  if (settings.scale === 'log') {
    const magnitude = Math.abs(value);
    if (magnitude <= 0) return 0;
    const logV = Math.log10(magnitude);
    const logMin = Math.log10(Math.max(range.min, 1e-10));
    const logMax = Math.log10(Math.max(range.max, 1e-10));
    if (logMax <= logMin) return 0.5;
    return Math.max(0, Math.min(1, (logV - logMin) / (logMax - logMin)));
  }

  if (range.max <= range.min) return 0.5;
  return Math.max(0, Math.min(1, (v - range.min) / (range.max - range.min)));
}

function resolveRange(residues: MappedResidue[], settings: ViewerSettings) {
  if (
    settings.range_mode === 'manual' &&
    settings.manual_min !== null &&
    settings.manual_max !== null &&
    settings.manual_max > settings.manual_min
  ) {
    const min = settings.use_abs_for_thickness
      ? Math.abs(settings.manual_min)
      : settings.manual_min;
    const max = settings.use_abs_for_thickness
      ? Math.abs(settings.manual_max)
      : settings.manual_max;
    return { min: Math.min(min, max), max: Math.max(min, max) };
  }
  return computeValueRange(residues, settings.scale, settings.use_abs_for_thickness);
}

export const Structure3D: React.FC<Structure3DProps> = ({
  structureFileUrl,
  mappedResidues,
  settings,
  onResidueHover,
  onResidueClick,
  highlightedResidue,
  selectedResidue,
  onReady,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const pluginRef = useRef<PluginContext | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const latestRef = useRef({ mappedResidues, settings, onResidueHover, onResidueClick });
  const lastReprRef = useRef<{ components: unknown[] } | null>(null);
  const theme = useContext(ThemeContext)?.theme ?? 'light';
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  latestRef.current = { mappedResidues, settings, onResidueHover, onResidueClick };

  /** Viewer background follows the app theme. */
  const applyViewerBackground = (plugin: PluginContext) => {
    if (!plugin.canvas3d) return;
    const bgColor = themeRef.current === 'dark' ? Color(0x1e293b) : Color(0xffffff);
    plugin.canvas3d.setProps({ renderer: { backgroundColor: bgColor } });
  };

  /** Render the current camera view to a PNG blob for download/export. */
  const exportPNG = async (): Promise<Blob | null> => {
    const plugin = pluginRef.current;
    if (!plugin || !plugin.canvas3d) return null;
    try {
      // Make sure the pixels we read are the current frame.
      plugin.canvas3d.requestDraw();
      const canvas = plugin.canvas3d.webgl.gl.canvas as HTMLCanvasElement;
      return await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), 'image/png');
      });
    } catch (err) {
      console.warn('[Structure3D] PNG snapshot failed', err);
      return null;
    }
  };

  // Hand the snapshot API to the parent once the plugin is mounted.
  useEffect(() => {
    if (!ready || !onReady) return;
    onReady({ exportPNG });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, onReady]);

  // Keep the canvas background in sync when the app theme changes.
  useEffect(() => {
    const plugin = pluginRef.current;
    if (plugin) applyViewerBackground(plugin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  // Create + mount the plugin exactly once.
  useEffect(() => {
    let cancelled = false;
    let plugin: PluginContext | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const init = async () => {
      try {
        plugin = new PluginContext(DefaultPluginSpec());
        await plugin.init();
        if (cancelled || !containerRef.current) {
          plugin.dispose();
          return;
        }

        await plugin.mountAsync(containerRef.current);
        if (cancelled) {
          plugin.dispose();
          return;
        }

        pluginRef.current = plugin;


        applyViewerBackground(plugin);

        // The container may have had zero size while mounting; force a resize
        // so the drawing buffer matches the element.
        plugin.handleResize();

        // Keep the canvas in sync with its container.
        const mounted = plugin;
        resizeObserver = new ResizeObserver(() => {
          mounted.handleResize();
        });
        resizeObserver.observe(containerRef.current);

        setReady(true);
        setIsLoading(false);
      } catch (err) {
        console.error('Failed to initialize Mol*', err);
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setIsLoading(false);
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      const p = pluginRef.current;
      pluginRef.current = null;
      loadedUrlRef.current = null;
      lastReprRef.current = null;
      if (p) p.dispose();
    };
  }, []);

  // Load the structure whenever the file changes.
  useEffect(() => {
    const plugin = pluginRef.current;
    if (!ready || !plugin || !structureFileUrl) return;
    if (loadedUrlRef.current === structureFileUrl) return;

    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      try {
        const prevUrl = loadedUrlRef.current;
        loadedUrlRef.current = structureFileUrl;

        // Remove anything already in the state so switching files is clean.
        if (prevUrl) {
          await plugin.clear();
        }

        // Fetch the structure text through the authenticated API client.
        // Mol*'s own downloader would hit /api/fs/read without the Bearer
        // token and get a 401, so we hand Mol* the payload directly instead.
        const response = await api.get(structureFileUrl, {
          responseType: 'text',
          transformResponse: [(data) => data],
        });
        if (cancelled) return;

        const text =
          typeof response.data === 'string' ? response.data : String(response.data);
        if (!text.trim()) {
          throw new Error('Structure file is empty');
        }

        const data = await plugin.builders.data.rawData(
          { data: text, label: structureFileUrl.split('/').pop() },
          { state: { isGhost: true } }
        );
        if (cancelled) return;

        const trajectory = await plugin.builders.structure.parseTrajectory(
          data,
          structureFormat(structureFileUrl)
        );
        if (cancelled) return;

        // 'default' preset builds model structure + default representations.
        await plugin.builders.structure.hierarchy.applyPreset(trajectory, 'default');
        if (cancelled) return;

        await rebuildRepresentation(plugin);
        if (cancelled) return;

        // Frame the whole scene; a headless mount has no UI focus behaviour.
        try {
          plugin.handleResize();
          plugin.canvas3d?.requestCameraReset();
        } catch (focusErr) {
          console.warn('[Structure3D] camera reset failed', focusErr);
        }

        if (!cancelled) {
          setIsLoading(false);
          setError(null);
        }
      } catch (err) {
        console.error('Failed to load structure into Mol*', err);
        loadedUrlRef.current = null;
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setIsLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [ready, structureFileUrl]);

  // Rebuild representation when metrics or viewer settings change.
  useEffect(() => {
    const plugin = pluginRef.current;
    if (!ready || !plugin || !loadedUrlRef.current) return;
    void rebuildRepresentation(plugin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    mappedResidues,
    settings.metric_key,
    settings.palette,
    settings.scale,
    settings.range_mode,
    settings.manual_min,
    settings.manual_max,
    settings.no_data_style,
    settings.use_abs_for_thickness,
    settings.color_by_signed_value,
  ]);

  // Sync hover / selection highlight from the linked bar chart + table.
  useEffect(() => {
    const plugin = pluginRef.current;
    if (!ready || !plugin) return;
    void highlightResidues(plugin, [highlightedResidue, selectedResidue], mappedResidues, settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, highlightedResidue, selectedResidue]);

  /** Register the metric-driven themes and swap the polymer representation to putty. */
  const rebuildRepresentation = async (plugin: PluginContext) => {
    const { mappedResidues: residues, settings: currentSettings } = latestRef.current;
    const hierarchy = plugin.managers.structure.hierarchy;
    const structures = hierarchy.current?.structures ?? [];
    if (structures.length === 0) return;

    const residueIndex = buildResidueIndex(residues.filter(r => r.has_data));
    const range = resolveRange(residues, currentSettings);
    const palette = currentSettings.palette as PaletteName;
    const diverging =
      (PALETTES[palette]?.diverging ?? false) ||
      (currentSettings.color_by_signed_value && range.min < 0 && range.max > 0);

    const colorFactory = () => ({
      // 'group' = one colour per residue, which is what per-residue metrics
      // need. ('location' is not a valid Mol* colour granularity and makes
      // ColorData.create return undefined.)
      factory: colorFactory,
      granularity: 'group' as const,
      color: (location: Location) => {
        const keys = residueKeys(location);
        for (const key of keys) {
          const residue = residueIndex.get(key);
          if (residue && residue.value !== null) {
            const t = normalizedFor(residue, currentSettings, range);
            return Color.fromHexStyle(getColorForValue(t, palette, diverging));
          }
        }
        return currentSettings.no_data_style === 'hidden'
          ? Color(0x3a3a3a)
          : NO_DATA_COLOR;
      },
      props: {},
      description:
        'Colours residues by the selected NMR metric. Residues without data are grey.',
    });

    const colorTheme = {
      name: COLOR_THEME_NAME,
      label: 'resoFlow metric',
      category: 'Residue',
      factory: colorFactory,
      getParams: () => ({}),
      defaultValues: {},
      isApplicable: () => true,
    };

    const sizeFactory = () => ({
      factory: sizeFactory,
      granularity: 'group' as const,
      size: (location: Location) => {
        const keys = residueKeys(location);
        for (const key of keys) {
          const residue = residueIndex.get(key);
          if (residue && residue.value !== null) {
            const t = normalizedFor(residue, currentSettings, range);
            // 0.3 .. 2.2 (× sizeFactor below) keeps the tube readable while
            // still showing a clear visual difference across the value range.
            return 0.3 + t * 1.9;
          }
        }
        return currentSettings.no_data_style === 'hidden' ? 0.02 : NO_DATA_SIZE;
      },
      props: {},
      description: 'Scales putty tube width by the selected NMR metric.',
    });

    const sizeTheme = {
      name: SIZE_THEME_NAME,
      label: 'resoFlow metric size',
      category: '',
      factory: sizeFactory,
      getParams: () => ({}),
      defaultValues: {},
      isApplicable: () => true,
    };

    try {
      const colorRegistry = plugin.representation.structure.themes.colorThemeRegistry;
      const sizeRegistry = plugin.representation.structure.themes.sizeThemeRegistry;

      const existingColor = colorRegistry.has(colorRegistry.get(COLOR_THEME_NAME));
      if (existingColor) colorRegistry.remove(colorRegistry.get(COLOR_THEME_NAME));
      const existingSize = sizeRegistry.has(sizeRegistry.get(SIZE_THEME_NAME));
      if (existingSize) sizeRegistry.remove(sizeRegistry.get(SIZE_THEME_NAME));

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      colorRegistry.add(colorTheme as any);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      sizeRegistry.add(sizeTheme as any);
    } catch (err) {
      console.warn('Failed to register custom Mol* themes', err);
    }

    // Collect existing component cells, then drop their representations.
    const components: { cell: unknown }[] = [];
    const representationsToRemove: unknown[] = [];
    for (const structure of structures) {
      for (const component of structure.components) {
        components.push({ cell: component.cell });
        representationsToRemove.push(...component.representations);
      }
    }
    if (representationsToRemove.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await hierarchy.remove(representationsToRemove as any);
    }

    const builder = plugin.builders.structure.representation;
    for (const component of components) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const props: any = {
          type: 'putty',
          typeParams: { sizeFactor: 0.45, visuals: 'polymer-tube' },
          color: COLOR_THEME_NAME,
          colorParams: {},
          size: SIZE_THEME_NAME,
          sizeParams: {},
        };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await builder.addRepresentation(component.cell as any, props);
      } catch (err) {
        console.warn('Failed to add putty representation', err);
      }
    }
    lastReprRef.current = { components };
  };

  /** Highlight hovered/selected residues in the 3D view. */
  const highlightResidues = async (
    plugin: PluginContext,
    targets: (MappedResidue | null | undefined)[],
    residues: MappedResidue[],
    _currentSettings: ViewerSettings
  ) => {
    const wanted = new Set<string>();
    for (const target of targets) {
      if (target) wanted.add(`${target.chain}|${target.struct_res_num}`);
    }
    void residues;

    if (wanted.size === 0) {
      plugin.managers.interactivity.lociHighlights.clearHighlights();
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structureRef = plugin.managers.structure.hierarchy.current?.structures[0] as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structure: any = structureRef?.cell?.obj?.data;
    if (!structure || !structure.units) return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lociList: any[] = [];
    for (const unit of structure.units) {
      if (!Unit.isAtomic(unit)) continue;
      const hierarchy = unit.model.atomicHierarchy;
      const residueCount = hierarchy.residues._rowCount;
      for (let r = 0; r < residueCount; r++) {
        const element = hierarchy.residueAtomSegments.offsets[r];
        const loc = StructureElement.Location.create(structure, unit, element);
        const chain = StructureProperties.chain.auth_asym_id(loc);
        const seq = StructureProperties.residue.auth_seq_id(loc);
        if (!wanted.has(`${chain}|${seq}`)) continue;
        lociList.push({ kind: 'element-location', structure, unit, element });
      }
    }

    if (lociList.length === 0) {
      plugin.managers.interactivity.lociHighlights.clearHighlights();
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (plugin.managers.interactivity.lociHighlights as any).highlightOnly({ loci: lociList });
    } catch (err) {
      console.warn('Failed to highlight residues', err);
    }
  };

  if (error) {
    return (
      <div
        style={{ width: '100%', height: '100%', minHeight: 400 }}
        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center"
      >
        <div className="text-center px-4">
          <p className="font-medium text-red-500">Failed to load 3D viewer</p>
          <p className="text-sm text-slate-500 mt-1">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{ width: '100%', height: '100%', minHeight: 500, position: 'relative' }}
      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden"
    >
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-white/70">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600" />
          <span className="ml-3 text-slate-500">Loading structure...</span>
        </div>
      )}
      {!isLoading && mappedResidues.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="text-sm text-slate-500">No mapped residues to display</span>
        </div>
      )}
    </div>
  );
};

export default Structure3D;
