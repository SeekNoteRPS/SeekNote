import { useEffect, useRef, useState } from 'react';

const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');

// Page-wide drag & drop. Chrome fires dragover continuously while a drag is over the page,
// so a short watchdog reliably ends the "dragging" state once the drag leaves the window.
// `overZone` tells whether the pointer is above the element in `zoneRef` (for highlighting).
export function useWindowFileDrop(onFiles, zoneRef) {
  const [dragging, setDragging] = useState(false);
  const [overZone, setOverZone] = useState(false);
  const latest = useRef(onFiles);
  latest.current = onFiles;

  useEffect(() => {
    let watchdog;
    const end = () => { clearTimeout(watchdog); setDragging(false); setOverZone(false); };
    const onDragOver = (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
      setOverZone(event.target instanceof Node && Boolean(zoneRef?.current?.contains(event.target)));
      clearTimeout(watchdog);
      watchdog = setTimeout(end, 180);
    };
    const onDrop = (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      end();
      latest.current(event.dataTransfer.files);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      clearTimeout(watchdog);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [zoneRef]);

  return { dragging, overZone };
}
