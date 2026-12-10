/**
 * Structure 3D Viewer using Mol* (molstar) - Headless mode.
 */

import React, { useEffect, useRef, useState } from 'react';
import * as Molstar from '../../lib/molstar/lib/mol-plugin-state/index.js';
import type { MappedResidue, ViewerSettings } from '../../lib/structureViewer';

interface Structure3DProps {
  structureFileUrl: string;
  mappedResidues: MappedResidue[];
  settings: ViewerSettings;
  onResidueHover?: (residue: MappedResidue | null) => void;
  onResidueClick?: (residue: MappedResidue | null) => void;
  highlightedResidue?: any | null;
  selectedResidue?: any | null;
}

export const Structure3D: React.FC<Structure3DProps> = ({
  structureFileUrl,
  mappedResidues,
  settings,
  onResidueHover,
  onResidueClick,
  highlightedResidue,
  selectedResidue,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [plugin, setPlugin] = useState<any>(null);

  // Initialize Mol* plugin
  useEffect(() => {
    let mounted = true;

    const initMolstar = async () => {
      try {
        const { PluginContext, DefaultPluginSpec } = Molstar;

        const pluginInstance = await PluginContext.create({
          spec: DefaultPluginSpec(),
          layout: {
            initial: {
              isExpanded: true,
              showControls: false,
              showLog: false,
              showMenu: false,
              showSequence: false,
              showViewport: true,
            },
          },
        });

        await pluginInstance.mount(containerRef.current!);

        const viewport = pluginInstance.canvas3d;
        viewport.setSize(containerRef.current!.clientWidth, containerRef.current!.clientHeight);
        viewport.setBackgroundColor(0xffffff);

        if (mounted) {
          setPlugin(pluginInstance);
          setIsLoading(false);
        }
      } catch (err: any) {
        console.error('Failed to initialize Mol*', err);
        if (mounted) {
          setError('Failed to load 3D viewer');
          setIsLoading(false);
        }
      }
    };

    initMolstar();

    return () => {
      mounted = false;
      if (plugin) {
        plugin.dispose();
      }
    };
  }, []);

  // Load structure and apply putty when plugin and data are ready
  useEffect(() => {
    if (!plugin || !structureFileUrl || mappedResidues.length === 0) return;

    const loadStructure = async () => {
      try {
        const { PluginCommands } = Molstar;

        await PluginCommands.Load.Structure(plugin, {
          url: structureFileUrl,
          type: 'data',
          format: structureFileUrl.endsWith('.cif') || structureFileUrl.endsWith('.mmcif') ? 'mmcif' : 'pdb',
        });

        await new Promise(resolve => setTimeout(resolve, 500));

        await applyPuttyRepresentation(plugin);
      } catch (err) {
        console.error('Failed to load structure', err);
      }
    };

    loadStructure();
  }, [plugin, structureFileUrl, mappedResidues, settings]);

  // Apply putty representation with custom size/color themes
  const applyPuttyRepresentation = async (plugin: any) => {
    try {
      const { PluginCommands } = Molstar;

      await PluginCommands.Representation.Structure.SetPreset(plugin, {
        preset: 'cartoon-putty',
      });

      await plugin.runTask(async () => {
        const repr = plugin.managers.representation;
        const puttyParams = repr.getParams('cartoon-putty');
        if (puttyParams) {
          puttyParams.sizeFactor = 1.0;
          puttyParams.scale = 1.0;
        }
      });
    } catch (err) {
      console.error('Failed to apply putty', err);
    }
  };

  if (isLoading) {
    return (
      <div ref={containerRef} style={{ width: '100%', height: '100%', minHeight: 400 }}>
        <div className="flex items-center justify-center h-full">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
          <span className="ml-3 text-slate-500">Loading structure...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div ref={containerRef} style={{ width: '100%', height: '100%', minHeight: 400 }}>
        <div className="flex items-center justify-center h-full text-red-500">
          <div className="text-center">
            <p className="font-medium">Failed to load 3D viewer</p>
            <p className="text-sm text-slate-500 mt-1">{error}</p>
            <p className="text-sm text-slate-500 mt-2">Make sure molstar is installed: npm install molstar</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', minHeight: 500 }}
      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden"
    />
  );
};

export default Structure3D;