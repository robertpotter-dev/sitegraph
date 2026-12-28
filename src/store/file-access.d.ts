/**
 * What the type checker does not know about yet: opening, saving and dropping files in place.
 * Only some browsers can do that, so the code looks for each of these before it uses it.
 * This file is for the type checker alone. It is not part of the app.
 */

interface FilePickerType {
  description: string;
  accept: Record<string, string[]>;
}

interface Window {
  showOpenFilePicker?(options: { types: FilePickerType[] }): Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?(options: {
    suggestedName?: string;
    types: FilePickerType[];
  }): Promise<FileSystemFileHandle>;
}

interface FileSystemHandle {
  queryPermission(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}

interface DataTransferItem {
  getAsFileSystemHandle(): Promise<FileSystemHandle | null>;
}
