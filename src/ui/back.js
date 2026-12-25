// The click or tap that brings the player back to the window never gives an order or presses a button lying under it.
// swallow(e) says whether to take it; back() then runs once, when the click is complete.
export function onReturn(swallow, back) {
  let came = -1e9, ours = false; addEventListener('focus', e => { came = e.timeStamp; });
  const take = e => {
    // The window gets its focus just before the click arrives, or on some phones just after the tap.
    if (e.type === 'pointerdown' && e.isPrimary) ours = (!document.hasFocus() || e.timeStamp - came < 300) && swallow(e);
    if (!ours) return; e.stopImmediatePropagation(); if (e.type === 'pointercancel') ours = false; if (e.type !== 'click' && e.type !== 'contextmenu' && e.type !== 'auxclick') return; e.preventDefault(); ours = false; back();
  };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'pointercancel', 'click', 'auxclick', 'contextmenu']) addEventListener(t, take, true);
}
