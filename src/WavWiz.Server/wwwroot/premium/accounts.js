// Premium r5: user accounts (Settings › This computer › Accounts & password). Real separate accounts with two roles, Admin and User.
// Guests don't need an account (Jukebox only). Desktop: anchored popovers; phone: bottom sheets (panel() from panels.js).
import { api } from '/js/util.js';

export function installAccounts(ctx) {
  const { S, I, esc, panel, pop, anchorPoint, toast, rerender, isPhone } = ctx;
  let data = null, zones = [], loading = false;
  const fmt = iso => { if (!iso) return 'never'; const d = new Date(iso), now = new Date(); const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === now.toDateString() ? 'Today ' + t : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + t; };
  const active = (u, la) => u.user.id === S.auth?.userId ? 'Active now' : fmt(la);
  const chip = (t, c) => '<span class="chip' + (c ? ' ' + c : '') + '">' + t + '</span>';
  const av = (u, cls = '') => '<div class="uav ' + esc(u.color || '') + ' ' + cls + '">' + esc(u.initial) + '</div>';
  async function load() {
    if (loading) return; loading = true;
    try { [data, zones] = await Promise.all([api('/users'), api('/groups').then(g => (g.groups || g || []).map(z => ({ id: z.id, name: z.name })))]); }
    catch { data = []; } finally { loading = false; rerender(); }
  }
  function devRows(u) {
    const t = u.tokens || [];
    return '<div class="udev"><div class="dh">Paired devices &amp; tokens</div>' + (t.length ? t.map(k => '<div class="dr" data-tok="' + k.id + '"><span class="ic">' + I(k.playerId ? 'system' : /home assistant/i.test(k.name) ? 'link' : 'users', 14) + '</span><div class="grow">' + esc(k.name) +
      ' <small>· ' + esc(k.role) + (k.lastIp ? ' · <span class="dip">' + esc(k.lastIp) + '</span>' : '') + ' · <span class="dlu">last used ' + esc(fmt(k.lastUsedAt)) + '</span></small></div><span class="btn sm dng" data-act="acc-revoke" data-id="' + k.id + '">Revoke</span></div>').join('') : '<div class="dr"><small class="dim">None yet</small></div>') + '</div>';
  }
  function usersCard() {
    if (data === null) { load(); return '<div class="card span2"><h3>Users</h3><div class="d">Loading…</div></div>'; }
    return '<div class="card span2 accs"><h3>Users<span style="margin-left:auto"><span class="btn sm pri" data-act="acc-add">' + I('plus', 14) + 'Add user</span></span></h3>' +
      '<div class="d">Each person signs in with their own name and password or PIN. Paired devices and tokens belong to a user.</div>' +
      (isPhone() ? '' : '<div class="uhd"><span style="width:56px"></span><span style="flex:1.3">NAME</span><span style="width:110px">ROLE</span><span style="flex:1">LAST ACTIVE</span><span style="width:34px"></span></div>') +
      data.map(u => '<div class="urow" data-user="' + u.user.id + '">' + av(u.user) + '<div class="nm"><b>' + esc(u.user.name) + '</b><small>' + (u.user.id === S.auth?.userId || (S.auth?.userId == null && u.user.owner && S.auth?.userName === u.user.name) ? 'Signed in on this device' : isPhone() ? 'Last active ' + esc(active(u, u.lastActive)).toLowerCase() : 'User') + '</small></div>' +
        (isPhone() ? chip(u.user.role === 'admin' ? 'Admin' : 'User', u.user.role === 'admin' ? 'teal' : '') : '<div style="width:110px">' + chip(u.user.role === 'admin' ? 'Admin' : 'User', u.user.role === 'admin' ? 'teal' : '') + '</div><div class="la">' + esc(active(u, u.lastActive)) + '</div>') +
        '<span class="dots" data-act="acc-menu" data-id="' + u.user.id + '" role="button" tabindex="0" aria-label="More for ' + esc(u.user.name) + '">' + I('dots', 18) + '</span></div>' + devRows(u)).join('') + '</div>';
  }
  function deviceCard() {
    const who = (S.auth?.userName || S.auth?.name || 'This device') + ' · ' + (S.auth?.role === 'admin' ? 'Admin' : 'User');
    return '<div class="card"><h3>This device</h3><div class="sr"><div class="grow"><b>Signed in as</b><small>' + esc(who) + '</small></div><span class="btn sm" data-act="acc-switch">Switch user</span></div>' +
      '<div class="sr"><div class="grow"><b>Sign out</b><small>This device can no longer control WavWiz until someone signs in again</small></div><span class="btn sm dng" data-act="acc-signout">Sign out</span></div></div>';
  }
  const rolesCard = () => '<div class="card"><h3>Roles</h3><div class="sr"><div class="grow"><b>Admin</b><small>Can change every setting and manage users</small></div></div><div class="sr"><div class="grow"><b>User</b><small>Can play, pause and change volume</small></div></div>' +
    '<div class="sm" style="margin-top:8px">Guests don’t need an account. They can use Jukebox only.</div></div>';
  const html = () => (S.auth?.role === 'admin' ? usersCard() : '') + deviceCard() + rolesCard();

  function form(title, u, at) {
    const edit = !!u, z = new Set(u?.zones || []);
    const pn = panel(title, at);
    pn.p.classList.add('acc-form'); pn.body.classList.add('accf');
    pn.body.innerHTML = '<div class="lb2" style="margin-top:4px">Name</div><input class="inp" name="name" maxlength="40" value="' + esc(u?.name || '') + '" autocomplete="off">' +
      '<div class="lb2">Role</div><div class="seg full" data-role="' + (u?.role || 'user') + '"><span data-v="admin" class="' + (u?.role === 'admin' ? 'on' : '') + '">Admin</span><span data-v="user" class="' + (u?.role !== 'admin' ? 'on' : '') + '">User</span></div>' +
      '<div class="lb2">' + (edit ? 'New password or PIN (optional)' : 'Password or PIN') + '</div><input class="inp" name="secret" type="password" autocomplete="new-password" placeholder="' + (edit ? 'Leave unchanged' : 'Password or 4–8 digit PIN') + '">' +
      '<div class="lb2">Can control zones <span class="dim" style="font-weight:500">(optional)</span></div><div class="zms">' + zones.map(g => '<span data-z="' + g.id + '" class="' + (z.has(g.id) ? 'on' : '') + '">' + esc(g.name) + '</span>').join('') + '</div>' +
      '<div class="sm" style="margin-top:6px">Leave all unselected to allow every zone.</div><div class="pm-pn-msg"></div>' +
      '<div class="pf">' + (edit ? '<span class="btn dng" data-x="remove">Remove</span>' : '') + '<span class="btn ghost" data-x="cancel">Cancel</span><span class="btn pri" data-x="ok">' + (edit ? 'Save' : 'Add user') + '</span></div>';
    const b = pn.body, msg = b.querySelector('.pm-pn-msg');
    b.querySelectorAll('.seg span').forEach(s => s.onclick = () => { b.querySelectorAll('.seg span').forEach(x => x.classList.toggle('on', x === s)); });
    b.querySelectorAll('.zms span').forEach(s => s.onclick = () => s.classList.toggle('on'));
    b.querySelector('[data-x=cancel]').onclick = pn.close;
    b.querySelector('[data-x=remove]')?.addEventListener('click', e => confirmRemove(u, e.currentTarget));
    b.querySelector('[data-x=ok]').onclick = async () => {
      const body = { name: b.querySelector('[name=name]').value.trim(), role: b.querySelector('.seg span.on').dataset.v, zones: [...b.querySelectorAll('.zms span.on')].map(s => +s.dataset.z) };
      const sec = b.querySelector('[name=secret]').value; if (sec || !edit) body.secret = sec;
      try { await api(edit ? '/users/' + u.id : '/users', { method: edit ? 'PUT' : 'POST', body }); pn.close(); toast(edit ? 'Saved' : 'User added'); data = null; load(); }
      catch (x) { msg.textContent = x.message; msg.classList.add('bad'); }
    };
    pn.fit(); b.querySelector('[name=name]').focus();
  }
  // anchored confirm in the same popover style (Remove user, Reset password)
  function confirmRemove(u, el) {
    const r = el?.getBoundingClientRect?.(), pn = panel('Remove ' + u.name + '?', r ? { x: r.left, y: r.bottom + 8 } : anchorPoint()); pn.p.classList.add('acc-conf'); pn.body.classList.add('accf');
    pn.body.innerHTML = '<div class="sm">' + esc(u.name) + ' can no longer sign in, and every device and token that belongs to them is signed out at once.</div><div class="pm-pn-msg"></div><div class="pf"><span class="btn ghost" data-x="cancel">Cancel</span><span class="btn dng" data-x="ok">Remove</span></div>';
    pn.body.querySelector('[data-x=cancel]').onclick = pn.close;
    pn.body.querySelector('[data-x=ok]').onclick = async () => { try { await api('/users/' + u.id, { method: 'DELETE' }); pn.close(); toast('Removed ' + u.name); data = null; load(); } catch (x) { const m = pn.body.querySelector('.pm-pn-msg'); m.textContent = x.message; m.classList.add('bad'); } };
    pn.fit();
  }
  function resetPassword(u, at) {
    const pn = panel('Reset password · ' + u.name, at); pn.p.classList.add('acc-conf'); pn.body.classList.add('accf');
    pn.body.innerHTML = '<div class="sm">Set a new password or 4–8 digit PIN for ' + esc(u.name) + '. Their devices stay signed in.</div><input class="inp" name="secret" type="password" autocomplete="new-password" placeholder="New password or PIN" style="margin-top:10px"><div class="pm-pn-msg"></div><div class="pf"><span class="btn ghost" data-x="cancel">Cancel</span><span class="btn pri" data-x="ok">Reset password</span></div>';
    pn.body.querySelector('[data-x=cancel]').onclick = pn.close;
    pn.body.querySelector('[data-x=ok]').onclick = async () => { try { await api('/users/' + u.id + '/reset-password', { method: 'POST', body: { secret: pn.body.querySelector('[name=secret]').value } }); pn.close(); toast('Password reset'); } catch (x) { const m = pn.body.querySelector('.pm-pn-msg'); m.textContent = x.message; m.classList.add('bad'); } };
    pn.fit(); pn.body.querySelector('input').focus();
  }
  const userById = id => data?.find(u => u.user.id === +id)?.user;
  function menuItems(u, at) {
    return [{ label: 'Edit', icon: 'pencil', run: () => form('Edit user · ' + u.name, u, at) }, { label: 'Reset password', icon: 'lock', run: () => resetPassword(u, at) }, '-',
      { label: 'Remove', icon: 'x', warn: true, run: () => confirmRemove(u, null) }];
  }
  async function act(a, ev) {
    const k = a.dataset.act, r = a.getBoundingClientRect(), at = { x: r.left, y: r.bottom + 8 };
    switch (k) {
      case 'acc-add': return form('Add user', null, { x: r.right - 440, y: r.bottom + 10 });
      case 'acc-menu': { const u = userById(a.dataset.id); if (u) pop(r.right - 210, r.bottom + 6, menuItems(u, at)); return true; }
      case 'acc-revoke': { try { await api('/tokens/' + a.dataset.id, { method: 'DELETE' }); toast('Revoked'); data = null; load(); } catch (x) { toast(x.message); } return true; }
      case 'acc-switch': await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); location.replace('/?who=1'); return true;
      case 'acc-signout': await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); location.reload(); return true;
    }
    return false;
  }
  return { html, act, menuItems, userById, reload: () => { data = null; load(); } };
}
