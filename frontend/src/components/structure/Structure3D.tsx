/**
 * Structure 3D Viewer using Mol* (molstar) - Headless mode.
 */

import React, { useEffect, useRef, useState } from 'react';
import * as Molstar from 'molstar';
import type { MappedResidue, ViewerSettings } from '../../lib/structureViewer';

interface Structure3DProps {
  structureFileUrl: string;
  mappedResidues: MappedResidue[];
  settings: ViewerSettings;
  _onResidueHover?: (residue: MappedResidue | null) => void;
  _onResidueClick?: (residue: MappedResidue | null) => void;
  _highlightedResidue?: any | null;
  _selectedResidue?: any | null;
}

export const Structure3D: React.FC<Structure3DProps> = ({
  structureFileUrl,
  mappedResidues,
  settings,
  _onResidueHover,
  _onResidueClick,
  _highlightedResidue,
  _selectedResidue,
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

  // Load structure and apply representation when plugin and data are ready
  useEffect(() => {
    if (!plugin || !structureFileUrl || mappedResidues.length === 0) return;

    const loadStructure = async () => {
      try {
        // Download structure from URL
        const data = await plugin.builders.data.download(
          { url: structureFileUrl, isBinary: false },
          { state: { isGhost: true } }
        );

        // Parse trajectory based on file format
        const format = structureFileUrl.endsWith('.cif') || structureFileUrl.endsWith('.mmcif') ? 'mmcif' : 'pdb';
        const trajectory = await plugin.builders.structure.parseTrajectory(data, format);

        // Apply default representation preset
        await plugin.builders.structure.hierarchy.applyPreset(trajectory, 'default');

        if (mounted) {
          // Apply putty representation settings if configured
          await applyPuttyRepresentation(plugin);
        }
      } catch (err) {
        console.error('Failed to load structure', err);
      }
    };

    let mounted = true;
    loadStructure();

    return () => {
      mounted = false;
    };
  }, [plugin, structureFileUrl, mappedResidues, settings]);

  // Apply putty representation with custom size/color themes
  const applyPuttyRepresentation = async (plugin: any) => {
    try {
      // Apply cartoon-putty preset
      await plugin.builders.structure.representation.applyPreset(
        plugin.state.data.root.obj,
        'cartoon-putty'
      );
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
            <p className="text-sm text-slate-500 mt-2">
              Make sure molstar is installed: npm install molstar
            </p>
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
