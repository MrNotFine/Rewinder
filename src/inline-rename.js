// Click a clip name to rename it in place. Enter or clicking away saves, Esc cancels.
window.inlineRename = (el, { get, save }) => {
  el.classList.add('renamable'); el.tabIndex = 0; el.setAttribute('role', 'button'); el.title = 'Click to rename';
  const edit = () => {
    if (el.querySelector('input') || el.dataset.norename) return;
    const old = get(), inp = document.createElement('input');
    inp.type = 'text'; inp.value = old; inp.className = 'renamer'; inp.maxLength = 120; inp.placeholder = 'Leave empty for the original name'; inp.spellcheck = false; inp.setAttribute('aria-label', 'Clip name');
    el.replaceChildren(inp); inp.focus(); inp.select();
    let done = false;
    const finish = async keep => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (!keep || v === old) { el.textContent = old; return; }
      inp.disabled = true;
      let r; try { r = await save(v); } catch (e) { r = { error: e.message }; }
      if (!r || r.error) { el.textContent = old; document.dispatchEvent(new CustomEvent('rewinder-toast', { detail: { text: (r && r.error) || 'Could not rename the clip.', opts: { bad: true } } })); }
      else el.textContent = r.name;
    };
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); };
    inp.onblur = () => finish(true);
    inp.onclick = e => e.stopPropagation();
  };
  el.onclick = edit;
  el.onkeydown = e => { if ((e.key === 'Enter' || e.key === 'F2') && !el.querySelector('input')) { e.preventDefault(); edit(); } };
};
