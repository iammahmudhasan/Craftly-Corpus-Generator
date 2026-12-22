import { useCallback, useRef, useState, type DragEvent } from 'react';
import { MAX_FILES } from '../crypto/files';
import { prepareFile, type ReadyFile } from './prepare';

/** Files chosen for the next message: from the menu, dropped on the chat, or pasted. */
export function useStagedFiles() {
  const [files, setFiles] = useState<ReadyFile[]>([]);
  const [working, setWorking] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const count = useRef(0);

  const add = useCallback(async (chosen: File[]) => {
    setError(null);
    const room = chosen.slice(0, Math.max(0, MAX_FILES - count.current));
    if (room.length < chosen.length) setError(`${MAX_FILES} files fit in one message.`);
    count.current += room.length;
    setWorking((n) => n + room.length);
    for (const file of room) {
      try {
        const ready = await prepareFile(file);
        setFiles((f) => [...f, ready]);
      } catch (err) {
        count.current--;
        setError(err instanceof Error ? err.message : `${file.name} could not be read.`);
      }
      setWorking((n) => n - 1);
    }
  }, []);
  const remove = useCallback((id: string) => {
    count.current--;
    setError(null);
    setFiles((f) => f.filter((x) => x.note.id !== id));
  }, []);
  const clear = useCallback(() => {
    count.current = 0;
    setFiles([]);
    setError(null);
  }, []);

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  const dropTarget = {
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false),
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(false);
      void add([...e.dataTransfer.files]);
    },
  };
  return { files, busy: working > 0, error, over, add: (chosen: File[]) => void add(chosen), remove, clear, dropTarget };
}
export type StagedFiles = ReturnType<typeof useStagedFiles>;
