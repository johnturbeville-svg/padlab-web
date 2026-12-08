// File System Access API dialogs (Chrome and Edge on Windows). Not in TypeScript's DOM types yet.
interface FilePickerAcceptType {
  description?: string;
  accept: Record<string, `.${string}`[]>;
}
interface OpenFilePickerOptions {
  id?: string;
  multiple?: boolean;
  types?: FilePickerAcceptType[];
}
interface SaveFilePickerOptions {
  id?: string;
  suggestedName?: string;
  types?: FilePickerAcceptType[];
}
interface Window {
  showOpenFilePicker?: (o?: OpenFilePickerOptions) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (o?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
}
interface ImportMetaEnv {
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_SOUNDS_URL?: string;
}
