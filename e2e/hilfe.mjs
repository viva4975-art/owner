// Zurück/Vor in Browser-Tests: Die App überspringt beim Zurückgehen die Seite vor dem Speichern (SCROLL_JS), darum
// kommen zwei Seitenwechsel hintereinander – warten, bis die Adresse steht.
const settle = async (p) => {
  await p.waitForTimeout(500);
  await p.waitForLoadState();
};
export const back = async (p) => {
  await p.goBack({ waitUntil: 'commit' }).catch(() => null);
  await settle(p);
};
export const forward = async (p) => {
  await p.goForward({ waitUntil: 'commit' }).catch(() => null);
  await settle(p);
};
