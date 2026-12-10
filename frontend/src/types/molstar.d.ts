// Mol* type declarations
declare module 'molstar' {
  export const PluginContext: any;
  export const DefaultPluginSpec: any;
  export const PluginCommands: any;
  export const PluginSpec: any;
  export const PluginStateObject: any;
  export const Color: any;
  export const ThemeRegistry: any;
  export const StructureRepresentationProvider: any;
  export const Canvas3D: any;
  export const DefaultPluginSpec: any;
  
  export interface PluginContext {
    create(options: any): Promise<any>;
    dispose(): void;
    runTask(task: any): Promise<any>;
    managers: {
      structure: {
        hierarchy: {
          current: any;
        };
      };
      representation: {
        getParams(name: string): any;
      };
    };
    canvas3d: {
      setSize(width: number, height: number): void;
      setBackgroundColor(color: number): void;
    };
    mount(container: HTMLElement): Promise<void>;
  }
  
  export interface DefaultPluginSpec {
    layout: {
      initial: {
        isExpanded: boolean;
        showControls: boolean;
        showLog: boolean;
        showMenu: boolean;
        showSequence: boolean;
        showViewport: boolean;
      };
    };
  }
}