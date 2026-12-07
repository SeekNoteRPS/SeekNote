import { useEffect, useRef, useState } from 'react';

// Two-step confirmation for destructive buttons: the first press arms (the button then says
// what a second press does), the second press within `ms` runs the action. Leaving the button
// (blur) or waiting disarms it.
//   const remove = useArmed(() => model.remove('INT8'));
//   <button onClick={remove.press} onBlur={remove.disarm}>{remove.armed ? '确认移除' : '移除'}</button>
export function useArmed(action, ms = 3000) {
  const [armed, setArmed] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const disarm = () => { clearTimeout(timer.current); setArmed(false); };
  const press = () => {
    if (!armed) {
      setArmed(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setArmed(false), ms);
      return;
    }
    disarm();
    action();
  };
  return { armed, press, disarm };
}
