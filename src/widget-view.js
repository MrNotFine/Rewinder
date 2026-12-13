(() => {
  const $ = i => document.getElementById(i), w = window.widget;
  let s = null;
  w.on(x => {
    s = x;
    $('bar').classList.toggle('on', !!s.running);
    $('t').textContent = s.running ? (s.game || 'Recording') : s.starting ? 'Starting…' : 'Rewinder';
    $('s').textContent = s.running ? `${s.buffered} of ${s.seconds} s ready` : s.starting ? 'Starting the buffer' : 'Replay buffer off';
    $('saveL').textContent = s.saving ? 'Saving…' : s.running ? `Save ${s.seconds < 60 ? s.seconds + ' s' : Math.round(s.seconds / 60) + ' min'}` : 'Start';
    $('save').disabled = !!s.saving || !!s.starting;
    $('save').title = s.running ? 'Save the last ' + s.seconds + ' seconds' : 'Start the replay buffer';
    $('mark').hidden = !s.markOn || !s.running; $('mc').textContent = s.marks ? String(s.marks) : '';
    $('mark').title = 'Mark this moment (' + (s.markKey || '') + ')';
  });
  $('save').onclick = () => w.act(s && s.running ? 'save' : 'start');
  $('mark').onclick = () => w.act('mark');
  $('open').onclick = () => w.act('open');
  $('x').onclick = () => w.act('hide');
})();
