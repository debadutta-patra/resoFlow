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
import { OrderedSet } from 'molstar/lib/mol-data/int.js';
import { Color } from 'molstar/lib/mol-util/color/index.js';
import type { Location } from 'molstar/lib/mol-model/location.js';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder.js';
import {
  isPolymerComponentData,
  residuesAboveThreshold,
  normalizeMagnitude,
  resolveColorSpec,
  resolveMagnitudeRange,
  tubeWidth,
  type ColorSpec,
  type MappedResidue,
  type ViewerSettings,
} from '../../lib/structureViewer';
import type { CameraSpec, ViewSpec } from '../../lib/viewSpec';
import { drawLegend } from '../../lib/legend';
import { ColorBarLegend } from './ColorBarLegend';
import api from '../../services/api';
import { ThemeContext } from '../../context/ThemeContext';

/** Options for a still export. */
export interface ImageExportOptions {
  /** Pixel multiplier over the on-screen canvas (1..4). */
  scale?: number;
  /** Transparent background instead of the scene background. */
  transparent?: boolean;
  /** Composite the colour bar into the image (default: on). */
  includeLegend?: boolean;
}

/** Imperative API the parent uses for snapshots and camera control. */
export interface Structure3DHandle {
  exportPNG: (options?: ImageExportOptions) => Promise<Blob | null>;
  /** Frame a residue: what a click in the table or chart does. */
  focusResidue: (residue: MappedResidue) => void;
  /** Current camera pose, or null before the plugin is ready. */
  getCamera: () => CameraSpec | null;
  /** Apply a saved pose (best effort). */
  applyCamera: (camera: CameraSpec) => void;
  /** Re-frame the whole scene. */
  resetCamera: () => void;
}

interface Structure3DProps {
  structureFileUrl: string;
  mappedResidues: MappedResidue[];
  settings: ViewerSettings;
  /** Representation and scene come from the ViewSpec. */
  viewSpec: ViewSpec;
  /** Shown in the colour bar. */
  metricLabel?: string;
  metricUnit?: string;
  /** Fired while the camera moves, for a linked second pane. */
  onCameraMove?: (camera: CameraSpec) => void;
  onResidueHover?: (residue: MappedResidue | null) => void;
  onResidueClick?: (residue: MappedResidue | null) => void;
  highlightedResidue?: MappedResidue | null;
  selectedResidue?: MappedResidue | null;
  /** Called once the viewer is mounted so the parent can request snapshots. */
  onReady?: (handle: Structure3DHandle) => void;
}

const COLOR_THEME_NAME = 'resoflow-metric';
const SIZE_THEME_NAME = 'resoflow-metric';
/** Label used to find (and replace) the sidechain component on rebuild. */
const SIDECHAIN_LABEL = 'resoFlow sidechains';
/** Label for the residue-label component (threshold highlighting). */
const LABEL_COMPONENT_LABEL = 'resoFlow labels';
/** Label for the probe-atom sphere component. */
const PROBE_COMPONENT_LABEL = 'resoFlow probes';
/** Label for the base polymer component (one model at a time). */
const POLYMER_LABEL = 'resoFlow polymer';

/**
 * Mol* representation for a base style.
 *
 * 'ribbon' is a slimmer cartoon: Mol* has no separate ribbon provider, and a
 * thinner size factor reads as a ribbon at figure scale.
 */
function baseRepresentationProps(base: string) {
  switch (base) {
    case 'cartoon':
      return { type: 'cartoon', typeParams: { sizeFactor: 0.2 } };
    case 'ribbon':
      return { type: 'cartoon', typeParams: { sizeFactor: 0.12 } };
    case 'surface':
      return { type: 'molecular-surface', typeParams: {} };
    case 'putty':
    default:
      return { type: 'putty', typeParams: { sizeFactor: 0.45, visuals: 'polymer-tube' } };
  }
}

/** Mol* expression: atoms of one model only (0-based, file order). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function modelTest(modelIndex: number): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return MS.core.rel.eq([(MS.struct.atomProperty as any).core.modelIndex(), modelIndex]);
}

/** The polymer of one model: what the viewer draws. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function polymerQuery(modelIndex: number): any {
  return MS.struct.generator.atomGroups({
    'atom-test': MS.core.logic.and([
      MS.core.set.has([MS.ammp('entityType'), 'polymer']),
      modelTest(modelIndex),
    ]),
  });
}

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

/**
 * The mapped residue behind a picked Mol* Loci.
 *
 * A plain click gives an atomic location; the residue may be in either auth or
 * label numbering, so both key forms are tried.
 */
function residueFromLoci(
  loci: unknown,
  index: Map<string, MappedResidue>
): MappedResidue | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const picked = loci as any;
  if (!picked || !StructureElement.Loci.is(picked)) return null;
  const elements = picked.elements;
  if (!elements || elements.length === 0) return null;

  const element = elements[0];
  const location = StructureElement.Location.create(picked.structure);
  // element.indices are UnitIndex values; a Location wants an ElementIndex.
  const unitIndex = OrderedSet.getAt(element.indices, 0);
  const elementIndex = element.unit.elements[unitIndex];
  StructureElement.Location.set(location, picked.structure, element.unit, elementIndex);
  for (const key of residueKeys(location)) {
    const residue = index.get(key);
    if (residue) return residue;
  }
  return null;
}

function normalizedFor(
  residue: MappedResidue,
  settings: ViewerSettings,
  range: { min: number; max: number }
): number {
  return normalizeMagnitude(residue.value ?? 0, settings.scale, range);
}

export const Structure3D: React.FC<Structure3DProps> = ({
  structureFileUrl,
  mappedResidues,
  settings,
  viewSpec,
  metricLabel = '',
  metricUnit = '',
  onCameraMove,
  onResidueHover,
  onResidueClick,
  highlightedResidue,
  selectedResidue,
  onReady,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const pluginRef = useRef<PluginContext | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const rebuildQueueRef = useRef<{ running: Promise<void> | null; next: PluginContext | null }>({
    running: null,
    next: null,
  });
  const latestRef = useRef({ mappedResidues, settings, viewSpec, onResidueHover, onResidueClick });
  const lastReprRef = useRef<{ components: unknown[] } | null>(null);
  // Serialised pose last applied, so a spec change does not fight the user.
  const appliedCameraRef = useRef<string>('');
  // Residue last selected by a click *inside* Mol*, so the focus effect does
  // not move the camera a second time.
  const internalSelectionRef = useRef<string | null>(null);
  const theme = useContext(ThemeContext)?.theme ?? 'light';
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  latestRef.current = { mappedResidues, settings, viewSpec, onResidueHover, onResidueClick };

  /**
   * Apply the scene settings: background, projection and the outline pass.
   *
   * 'theme' keeps the background in step with the app's light/dark mode; the
   * explicit options exist so a figure can be prepared for a white slide.
   */
  const applyScene = (plugin: PluginContext) => {
    if (!plugin.canvas3d) return;
    const { scene } = latestRef.current.viewSpec;

    const bgColor =
      scene.background === 'white'
        ? Color(0xffffff)
        : scene.background === 'black'
          ? Color(0x000000)
          : themeRef.current === 'dark'
            ? Color(0x1e293b)
            : Color(0xffffff);

    try {
      plugin.canvas3d.setProps({
        renderer: { backgroundColor: bgColor },
        camera: { mode: scene.ortho ? 'orthographic' : 'perspective' },
        postprocessing: {
          outline: scene.outline
            ? { name: 'on', params: { scale: 1.7, threshold: 0.33, color: Color(0x000000), includeTransparent: false } }
            : { name: 'off', params: {} },
        },
      });
    } catch (err) {
      console.warn('[Structure3D] could not apply scene settings', err);
    }
  };

  /**
   * Render the current view to a PNG.
   *
   * Mol*'s viewport screenshot helper renders off-screen at an arbitrary size
   * and with a transparent background, which is what makes a real 2x/4x export
   * possible. The colour bar is composited into the same image so a figure
   * carries its key.
   */
  const exportPNG = async (options: ImageExportOptions = {}): Promise<Blob | null> => {
    const plugin = pluginRef.current;
    if (!plugin || !plugin.canvas3d) return null;

    const scale = Math.min(4, Math.max(1, options.scale ?? 2));
    const canvas = plugin.canvas3d.webgl.gl.canvas as HTMLCanvasElement;
    const width = Math.max(1, Math.round((canvas?.width || 1200) * scale));
    const height = Math.max(1, Math.round((canvas?.height || 900) * scale));

    const loadImage = (uri: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = uri;
      });

    let source: CanvasImageSource | null = null;
    let sourceWidth = width;
    let sourceHeight = height;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const helper = (plugin.helpers as any)?.viewportScreenshot;
    if (helper) {
      try {
        helper.behaviors.values.next({
          ...helper.values,
          resolution: { name: 'custom', params: { width, height } },
          transparent: options.transparent === true,
        });
        const uri: string = await helper.getImageDataUri();
        const image = await loadImage(uri);
        source = image;
        sourceWidth = image.width;
        sourceHeight = image.height;
      } catch (err) {
        console.warn('[Structure3D] offscreen render failed, falling back', err);
      }
    }

    if (!source) {
      // Fallback: the on-screen canvas at its own resolution.
      try {
        plugin.canvas3d.requestDraw();
        source = canvas;
        sourceWidth = canvas.width;
        sourceHeight = canvas.height;
      } catch (err) {
        console.warn('[Structure3D] PNG snapshot failed', err);
        return null;
      }
    }

    try {
      const output = document.createElement('canvas');
      output.width = sourceWidth;
      output.height = sourceHeight;
      const ctx = output.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(source, 0, 0, sourceWidth, sourceHeight);

      const includeLegend =
        options.includeLegend !== false && latestRef.current.viewSpec.scene.legend !== false;
      if (includeLegend) {
        const { mappedResidues, settings, viewSpec } = latestRef.current;
        const spec = resolveColorSpec(mappedResidues, settings);
        drawLegend(
          ctx,
          {
            min: spec.range.min,
            max: spec.range.max,
            signed: spec.range.diverging,
            log: spec.range.log,
            palette: spec.palette,
            reverse: settings.reverse,
            label: metricLabel || viewSpec.metric.name || 'metric',
            unit: metricUnit,
          },
          sourceWidth,
          sourceHeight
        );
      }

      // Mol*'s screenshot stops the animation loop; ask for a redraw so the
      // viewer keeps responding after an export.
      plugin.canvas3d.requestDraw();

      return await new Promise<Blob | null>((resolve) => {
        output.toBlob((blob) => resolve(blob), 'image/png');
      });
    } catch (err) {
      console.warn('[Structure3D] PNG snapshot failed', err);
      return null;
    }
  };

  /** Read the current camera pose. */
  const getCamera = (): CameraSpec | null => {
    const canvas = pluginRef.current?.canvas3d;
    if (!canvas?.camera) return null;
    try {
      const snapshot = canvas.camera.getSnapshot();
      return {
        position: [snapshot.position[0], snapshot.position[1], snapshot.position[2]],
        target: [snapshot.target[0], snapshot.target[1], snapshot.target[2]],
        up: [snapshot.up[0], snapshot.up[1], snapshot.up[2]],
        fov: snapshot.fov,
        // Mol* tracks the scene radius; the exporters use it for clip planes.
        radius: typeof snapshot.radius === 'number' ? snapshot.radius : null,
      };
    } catch (err) {
      console.warn('[Structure3D] could not read the camera', err);
      return null;
    }
  };

  /** Apply a saved camera pose. */
  const applyCamera = (camera: CameraSpec) => {
    const canvas = pluginRef.current?.canvas3d;
    if (!canvas?.camera) return;
    try {
      canvas.camera.setState(
        {
          // Vec3 carries a discriminator in its type; the camera accepts plain
          // number triples at runtime.
          position: camera.position as unknown as typeof canvas.camera.position,
          target: camera.target as unknown as typeof canvas.camera.target,
          up: camera.up as unknown as typeof canvas.camera.up,
          fov: camera.fov,
        },
        0
      );
      canvas.requestDraw();
    } catch (err) {
      console.warn('[Structure3D] could not apply the saved camera', err);
    }
  };

  const resetCamera = () => {
    pluginRef.current?.canvas3d?.requestCameraReset();
  };

  // Hand the snapshot API to the parent once the plugin is mounted.
  useEffect(() => {
    if (!ready || !onReady) return;
    onReady({ exportPNG, focusResidue, getCamera, applyCamera, resetCamera });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, onReady]);

  // Keep the scene in sync with the app theme and the scene settings.
  useEffect(() => {
    const plugin = pluginRef.current;
    if (plugin) applyScene(plugin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    theme,
    viewSpec.scene.background,
    viewSpec.scene.ortho,
    viewSpec.scene.outline,
  ]);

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


        applyScene(plugin);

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

        await requestRebuild(plugin);
        if (cancelled) return;

        // Restore the saved pose if there is one; otherwise frame the scene
        // (a headless mount has no UI focus behaviour of its own).
        try {
          plugin.handleResize();
          const savedCamera = latestRef.current.viewSpec.scene.camera;
          if (savedCamera) {
            appliedCameraRef.current = JSON.stringify(savedCamera);
            applyCamera(savedCamera);
          } else {
            plugin.canvas3d?.requestCameraReset();
          }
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
          // A 404 here means the file the view points at is gone; say so in
          // words rather than showing "Request failed with status code 404".
          const status = (err as { response?: { status?: number } })?.response?.status;
          setError(
            status === 404
              ? 'The structure file for this view no longer exists. Pick another file or upload it again.'
              : err instanceof Error
                ? err.message
                : String(err)
          );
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
    void requestRebuild(plugin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    mappedResidues,
    settings.metric_key,
    settings.palette,
    settings.scale,
    settings.transform,
    settings.range_mode,
    settings.manual_min,
    settings.manual_max,
    settings.no_data_style,
    settings.use_abs_for_thickness,
    settings.color_by_signed_value,
    settings.no_data_style,
    // representation changes rebuild the geometry, not just its colours
    viewSpec.representation.base,
    viewSpec.representation.data_mode,
    viewSpec.representation.min_width,
    viewSpec.representation.show_sidechains,
    viewSpec.representation.probe_spheres,
    viewSpec.structure.model,
    viewSpec.representation.sphere_scale,
    viewSpec.highlight.label_residues,
    viewSpec.highlight.threshold,
  ]);

  // Mirror picks and hovers in Mol* back into the app, so clicking a residue in
  // 3D selects it in the table and chart (the other direction lives in the
  // highlight effect and the focusResidue handle).
  useEffect(() => {
    if (!ready) return;
    const plugin = pluginRef.current;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const interaction = (plugin?.behaviors as any)?.interaction;
    if (!interaction) return;

    let lastHoverKey: string | null = null;

    const handle = (event: { current?: { loci?: unknown } }, kind: 'click' | 'hover') => {
      const residues = latestRef.current.mappedResidues;
      const index = buildResidueIndex(residues);
      const residue = residueFromLoci(event?.current?.loci, index);
      const key = residue ? `${residue.chain}|${residue.struct_res_num}` : null;

      if (kind === 'click') {
        internalSelectionRef.current = key;
        latestRef.current.onResidueClick?.(residue);
        return;
      }
      if (key === lastHoverKey) return;
      lastHoverKey = key;
      latestRef.current.onResidueHover?.(residue);
    };

    const subs = [
      interaction.click?.subscribe((e: { current?: { loci?: unknown } }) => handle(e, 'click')),
      interaction.hover?.subscribe((e: { current?: { loci?: unknown } }) => handle(e, 'hover')),
    ].filter(Boolean);

    return () => {
      for (const sub of subs) sub?.unsubscribe();
    };
  }, [ready]);

  // Focus the camera when the selection came from outside the 3D view (a table
  // row or a bar). A click inside Mol* already placed the camera.
  useEffect(() => {
    if (!ready || !selectedResidue) return;
    const key = `${selectedResidue.chain}|${selectedResidue.struct_res_num}`;
    if (internalSelectionRef.current === key) return;
    focusResidue(selectedResidue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedResidue]);

  // Report camera movement so a comparison pane can follow it. Throttled to one
  // update per frame; the parent guards against echo loops.
  useEffect(() => {
    if (!ready || !onCameraMove) return;
    const canvas = pluginRef.current?.canvas3d;
    if (!canvas?.camera) return;

    let frame: number | null = null;
    const subscription = canvas.camera.stateChanged.subscribe(() => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        const camera = getCamera();
        if (camera) onCameraMove(camera);
      });
    });

    return () => {
      subscription.unsubscribe();
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, onCameraMove]);

  // Apply the stored camera when it changes without reloading the structure,
  // e.g. when a saved view is applied.
  useEffect(() => {
    if (!ready) return;
    const camera = viewSpec.scene.camera;
    const key = camera ? JSON.stringify(camera) : '';
    if (key === appliedCameraRef.current) return;
    appliedCameraRef.current = key;
    if (camera) applyCamera(camera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, viewSpec.scene.camera]);

  // Sync hover / selection highlight from the linked bar chart + table.
  useEffect(() => {
    const plugin = pluginRef.current;
    if (!ready || !plugin) return;
    void highlightResidues(plugin, [highlightedResidue, selectedResidue], mappedResidues, settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    highlightedResidue,
    selectedResidue,
    viewSpec.highlight.threshold,
    mappedResidues,
  ]);

  /**
   * Rebuild now, or once more after the rebuild in progress. A slider asks many
   * times a second, and two rebuilds at once would each draw the model.
   */
  const requestRebuild = (plugin: PluginContext): Promise<void> => {
    const queue = rebuildQueueRef.current;
    queue.next = plugin;
    queue.running ??= (async () => {
      try {
        while (queue.next) {
          const target = queue.next;
          queue.next = null;
          try {
            await rebuildRepresentation(target);
          } catch (err) {
            // A newer request replaces the one that failed.
            if (!queue.next) throw err;
          }
        }
      } finally {
        queue.running = null;
      }
    })();
    return queue.running;
  };

  /** Register the metric-driven themes and swap the polymer representation to putty. */
  const rebuildRepresentation = async (plugin: PluginContext) => {
    const {
      mappedResidues: residues,
      settings: currentSettings,
      viewSpec: currentViewSpec,
    } = latestRef.current;
    const representationSpec = currentViewSpec.representation;
    const modelIndex = currentViewSpec.structure.model ?? 0;
    const builder = plugin.builders.structure.representation;
    const hierarchy = plugin.managers.structure.hierarchy;
    const structures = hierarchy.current?.structures ?? [];
    if (structures.length === 0) return;

    const residueIndex = buildResidueIndex(residues);
    // Colour and width are resolved separately: colour can encode the sign of
    // a signed metric, width can only encode its magnitude.
    const colorSpec: ColorSpec = resolveColorSpec(residues, currentSettings);
    const widthRange = resolveMagnitudeRange(residues);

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
          if (!residue) continue;
          if (residue.status === 'ok' && residue.value !== null) {
            return Color.fromHexStyle(colorSpec.colorFor(residue.value));
          }
          if (residue.status === 'failed') {
            return Color.fromHexStyle(currentSettings.failed_color);
          }
          // 'no_data' (and any unexpected state) falls through to grey.
          break;
        }
        return currentSettings.no_data_style === 'hidden'
          ? Color(0x3a3a3a)
          : Color.fromHexStyle(currentSettings.no_data_color);
      },
      props: {},
      description:
        'Colours residues by the selected NMR metric; grey = no data, amber = fit failed.',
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
          if (residue?.status === 'ok' && residue.value !== null) {
            const t = normalizedFor(residue, currentSettings, widthRange);
            return tubeWidth(t, representationSpec.min_width, currentSettings.no_data_style);
          }
        }
        return tubeWidth(null, representationSpec.min_width, currentSettings.no_data_style);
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

    // Remove helper components from the previous rebuild: they are polymer, so
    // they would otherwise be treated as base components and drawn twice.
    await removeExtraComponent(plugin, SIDECHAIN_LABEL);
    await removeExtraComponent(plugin, LABEL_COMPONENT_LABEL);
    await removeExtraComponent(plugin, PROBE_COMPONENT_LABEL);
    await removeExtraComponent(plugin, POLYMER_LABEL);

    // Drop every representation the preset created: from here on this view
    // owns what is drawn.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const presetRepresentations: any[] = [];
    for (const structure of structures) {
      for (const component of structure.components) {
        presetRepresentations.push(...component.representations);
      }
    }
    if (presetRepresentations.length > 0) {
      await hierarchy.remove(presetRepresentations);
    }

    // Draw the polymer of the selected model only. Building our own component
    // is what makes the model selector work: the preset gives one component
    // containing every model of an ensemble.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structureRef = hierarchy.current?.structures[0] as any;
    const components: { cell: unknown }[] = [];
    if (structureRef?.cell) {
      try {
        const created = await plugin.builders.structure.tryCreateComponentFromExpression(
          structureRef.cell,
          polymerQuery(modelIndex),
          'resoflow-polymer',
          { label: POLYMER_LABEL }
        );
        if (created) components.push({ cell: created.cell });
      } catch (err) {
        console.warn('[Structure3D] could not build the polymer component', err);
      }
    }

    // Fallback for a file the expression rejects (or a polymer-free test case):
    // use the preset's polymer components as before.
    if (components.length === 0) {
      for (const structure of structures) {
        for (const component of structure.components) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const data = (component.cell as any)?.obj?.data;
          if (isPolymerComponentData(data)) components.push({ cell: component.cell });
        }
      }
    }


    const base = baseRepresentationProps(representationSpec.base);
    // Surfaces ignore the size theme, and a colour-only view must not let width
    // encode the metric.
    const useSizeTheme =
      representationSpec.base !== 'surface' &&
      representationSpec.data_mode === 'width_and_color';

    for (const component of components) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const props: any = {
          ...base,
          color: COLOR_THEME_NAME,
          colorParams: {},
          ...(useSizeTheme ? { size: SIZE_THEME_NAME, sizeParams: {} } : {}),
        };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await builder.addRepresentation(component.cell as any, props);
      } catch (err) {
        console.warn('Failed to add putty representation', err);
      }
    }
    if (representationSpec.show_sidechains) {
      await addSidechainComponent(plugin, representationSpec.sphere_scale);
    }

    if (representationSpec.probe_spheres) {
      await addProbeComponent(plugin, residues, representationSpec.sphere_scale);
    }

    const highlightSpec = currentViewSpec.highlight;
    if (highlightSpec.label_residues) {
      await addLabelComponent(
        plugin,
        residuesAboveThreshold(
          residues,
          highlightSpec.threshold,
          currentSettings.transform === 'signed'
        )
      );
    }

    lastReprRef.current = { components };
  };

  /** Remove a helper component created by a previous rebuild, if any. */
  const removeExtraComponent = async (plugin: PluginContext, label: string) => {
    const structureRefs = plugin.managers.structure.hierarchy.current?.structures ?? [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stale: any[] = [];
    for (const structure of structureRefs) {
      for (const component of structure.components) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const params = (component.cell as any)?.transform?.params;
        if (params?.label === label) stale.push(component);
      }
    }
    if (stale.length === 0) return;
    try {
      await plugin.managers.structure.hierarchy.remove(stale);
    } catch (err) {
      console.warn(`[Structure3D] could not remove ${label}`, err);
    }
  };

  /**
   * Label the threshold residues.
   *
   * A `label` representation only covers the component it is added to, so the
   * residues are selected into their own component first. Best effort: a failed
   * expression leaves the highlight intact.
   */
  const addLabelComponent = async (plugin: PluginContext, residues: MappedResidue[]) => {
    if (residues.length === 0) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structureRef = plugin.managers.structure.hierarchy.current?.structures[0] as any;
    if (!structureRef?.cell) return;

    // Mol* matches on the structure's own (auth) numbering.
    const numbers = residues.map(r => r.struct_auth_res_num ?? r.struct_res_num);
    const query = MS.struct.generator.atomGroups({
      'residue-test': MS.core.set.has([MS.ammp('auth_seq_id'), ...numbers]),
      'atom-test': modelTest(latestRef.current.viewSpec.structure.model ?? 0),
    });

    try {
      const created = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureRef.cell,
        query,
        'resoflow-labels',
        { label: LABEL_COMPONENT_LABEL }
      );
      if (!created) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await plugin.builders.structure.representation.addRepresentation(created.cell as any, {
        type: 'label',
        typeParams: {
          level: 'residue',
          visuals: ['label-text'],
          sizeFactor: 1,
          background: true,
          backgroundOpacity: 0.5,
        },
      });
    } catch (err) {
      console.warn('[Structure3D] could not add residue labels', err);
    }
  };

  /**
   * Add a sidechain ball-and-stick component.
   *
   * Creating a component from a Mol* script is the only way to restrict a
   * representation to a subset of atoms. It is best effort: if the expression
   * is rejected the viewer keeps the base representation.
   */
  const addSidechainComponent = async (plugin: PluginContext, sizeFactor: number) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structureRef = plugin.managers.structure.hierarchy.current?.structures[0] as any;
    if (!structureRef?.cell) return;

    const sidechainQuery = MS.struct.generator.atomGroups({
      'atom-test': MS.core.logic.and([
        MS.core.set.has([MS.ammp('entityType'), 'polymer']),
        MS.core.logic.not([MS.core.set.has([MS.ammp('label_atom_id'), 'N', 'CA', 'C', 'O'])]),
        modelTest(latestRef.current.viewSpec.structure.model ?? 0),
      ]),
    });

    try {
      const created = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureRef.cell,
        sidechainQuery,
        'resoflow-sidechains',
        { label: SIDECHAIN_LABEL }
      );
      if (!created) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await plugin.builders.structure.representation.addRepresentation(created.cell as any, {
        type: 'ball-and-stick',
        typeParams: { sizeFactor: Math.max(0.1, 0.25 * sizeFactor) },
        color: 'element-symbol',
        colorParams: {},
      });
    } catch (err) {
      console.warn('[Structure3D] could not add sidechain representation', err);
    }
  };

  /** Loci for the given residues, in both numbering schemes. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lociForResidues = (plugin: PluginContext, wanted: Set<string>): any[] => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structureRef = plugin.managers.structure.hierarchy.current?.structures[0] as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structure: any = structureRef?.cell?.obj?.data;
    if (!structure || !structure.units) return [];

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
        const labelSeq = StructureProperties.residue.label_seq_id(loc);
        if (
          wanted.has(`${chain}|${seq}`) ||
          (!Number.isNaN(labelSeq) && wanted.has(`${chain}|${labelSeq}`))
        ) {
          lociList.push({ kind: 'element-location', structure, unit, element });
        }
      }
    }
    return lociList;
  };

  /**
   * Put a sphere on the probe atom (backbone N) of every residue with data.
   *
   * Makes sparse coverage findable in a cartoon view, where a two-residue
   * stretch is otherwise almost invisible.
   */
  const addProbeComponent = async (plugin: PluginContext, residues: MappedResidue[], scale: number) => {
    const dataResidues = residues.filter(r => r.status === 'ok');
    if (dataResidues.length === 0) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const structureRef = plugin.managers.structure.hierarchy.current?.structures[0] as any;
    if (!structureRef?.cell) return;

    const numbers = dataResidues.map(r => r.struct_auth_res_num ?? r.struct_res_num);
    const query = MS.struct.generator.atomGroups({
      'residue-test': MS.core.set.has([MS.ammp('auth_seq_id'), ...numbers]),
      'atom-test': MS.core.logic.and([
        MS.core.set.has([MS.ammp('label_atom_id'), 'N']),
        modelTest(latestRef.current.viewSpec.structure.model ?? 0),
      ]),
    });

    try {
      const created = await plugin.builders.structure.tryCreateComponentFromExpression(
        structureRef.cell,
        query,
        'resoflow-probes',
        { label: PROBE_COMPONENT_LABEL }
      );
      if (!created) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const props: any = {
        type: 'spacefill',
        typeParams: { sizeFactor: Math.max(0.2, 0.6 * scale) },
        // The metric colour theme, so a probe sphere matches its residue.
        color: COLOR_THEME_NAME,
        colorParams: {},
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await plugin.builders.structure.representation.addRepresentation(created.cell as any, props);
    } catch (err) {
      console.warn('[Structure3D] could not add probe spheres', err);
    }
  };

  /** Highlight hovered/selected residues, plus anything above the threshold. */
  const highlightResidues = async (
    plugin: PluginContext,
    targets: (MappedResidue | null | undefined)[],
    residues: MappedResidue[],
    currentSettings: ViewerSettings
  ) => {
    const wanted = new Set<string>();
    for (const target of targets) {
      if (target) wanted.add(`${target.chain}|${target.struct_res_num}`);
    }
    const highlightSpec = latestRef.current.viewSpec.highlight;
    for (const residue of residuesAboveThreshold(
      residues,
      highlightSpec.threshold,
      currentSettings.transform === 'signed'
    )) {
      wanted.add(`${residue.chain}|${residue.struct_res_num}`);
    }

    if (wanted.size === 0) {
      plugin.managers.interactivity.lociHighlights.clearHighlights();
      return;
    }

    const lociList = lociForResidues(plugin, wanted);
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

  /** Frame one residue. Called when the table or chart selects it. */
  const focusResidue = (residue: MappedResidue) => {
    const plugin = pluginRef.current;
    if (!plugin) return;
    const lociList = lociForResidues(
      plugin,
      new Set([`${residue.chain}|${residue.struct_res_num}`])
    );
    if (lociList.length === 0) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (plugin.managers.camera as any).focusLoci(lociList, { durationMs: 250 });
    } catch (err) {
      console.warn('[Structure3D] could not focus the residue', err);
    }
  };

  return (
    <div
      style={{ width: '100%', height: '100%', position: 'relative' }}
      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden"
    >
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      {error && (
        // An overlay, not a replacement: the canvas node stays mounted, so a
        // retry (or a corrected structure file) can actually draw again.
        <div className="absolute inset-0 flex items-center justify-center bg-white/85 dark:bg-slate-900/85">
          <div className="text-center px-4 max-w-sm">
            <p className="font-medium text-red-600 dark:text-red-500">
              Failed to load 3D viewer
            </p>
            <p className="text-sm text-slate-900 dark:text-slate-200 mt-1">{error}</p>
          </div>
        </div>
      )}
      {viewSpec.scene.legend && (
        <div className="absolute bottom-3 left-3 z-10 pointer-events-none">
          <ColorBarLegend
            residues={mappedResidues}
            settings={settings}
            metricLabel={metricLabel}
            metricUnit={metricUnit}
          />
        </div>
      )}
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-white/70">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600" />
          <span className="ml-3 text-slate-900 dark:text-slate-200">Loading structure...</span>
        </div>
      )}
      {!isLoading && mappedResidues.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="text-sm text-slate-900 dark:text-slate-200">No mapped residues to display</span>
        </div>
      )}
    </div>
  );
};

export default Structure3D;
