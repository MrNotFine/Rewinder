// Finds the saved microphone in a list of devices, even when Windows has given it a new id
// or renumbered it ("Microphone (2- fifine)" becomes "Microphone (3- fifine)" after replugging).
(() => {
  const norm = s => String(s || '').toLowerCase().replace(/\(\s*\d+\s*-\s*/g, '(').replace(/\s+/g, ' ').trim();
  const core = s => norm(s).replace(/^(default|communications)\s*-\s*/, '').replace(/^.*?\(([^()]+)\)\s*$/, '$1').trim();
  // devs: audioinput devices. Returns the matching device or null (null means: use the Windows default).
  function find(devs, id, label) {
    const real = devs.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications');
    if (id) { const d = real.find(x => x.deviceId === id); if (d) return d; }
    if (!label) return null;
    return real.find(x => x.label === label) || real.find(x => norm(x.label) === norm(label))
      || (core(label).length > 2 ? real.find(x => core(x.label) === core(label)) : null) || null;
  }
  // The name of the device Windows uses as its default microphone, if it can be told.
  function defaultName(devs) {
    const d = devs.find(x => x.deviceId === 'default');
    if (d && d.label) return d.label.replace(/^Default\s*-\s*/i, '');
    const real = devs.filter(x => x.deviceId !== 'communications');
    return real.length && real[0].label ? real[0].label : '';
  }
  window.rewinderMic = { find, defaultName, norm };
})();
