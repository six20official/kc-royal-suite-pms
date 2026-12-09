// Reservation and payment verification UI. Requires migration 004 to be applied first.
(() => {
  const $ = id => document.getElementById(id);
  const money = n => '₦' + Number(n || 0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
  const rooms = [
    ['104','Standard',35000],['105','Standard',35000],['113','Standard',35000],
    ...['101','102','103','106','107','108','109','110','111','112','114','117','118','119'].map(r=>[r,'Deluxe',40000]),
    ['115','Classic Suite',45000],['116','Classic Suite',45000],
    ...['121','122','123','124'].map(r=>[r,'Executive',50000])
  ];
  let activeReservation = null;
  let busy = false;

  function mount() {
    if ($('reservationEnginePanel')) return;
    const anchor = $('paymentForm');
    if (!anchor) return;
    const section = document.createElement('section');
    section.className = 'panel';
    section.id = 'reservationEnginePanel';
    section.innerHTML = `
      <div class="todayHead"><div><h2>Reservations & Verified Check-in</h2><p class="muted">A reservation is not a check-in. Full accommodation payment must be verified before the guest enters the room.</p></div><span class="pill">Database controlled</span></div>
      <div class="notice" style="margin-top:12px">This workflow becomes active only after migration 004 is applied in Supabase. It stores reservations and payment approvals in the database, separately from the older receipt form below.</div>
      <details class="compactDetails" open>
        <summary>Create a reservation</summary>
        <form id="kcReservationForm" class="grid" style="margin-top:12px">
          <div class="field"><label for="krGuest">Guest name *</label><input id="krGuest" required></div>
          <div class="field"><label for="krPhone">Phone</label><input id="krPhone" inputmode="tel"></div>
          <div class="field"><label for="krRoom">Room *</label><select id="krRoom" required><option value="">Select room</option>${rooms.map(r=>`<option value="${r[0]}" data-rate="${r[2]}">${r[0]} — ${r[1]} (${money(r[2])}/night)</option>`).join('')}</select></div>
          <div class="field"><label for="krCheckin">Check-in date *</label><input id="krCheckin" type="date" required></div>
          <div class="field"><label for="krCheckout">Check-out date *</label><input id="krCheckout" type="date" required></div>
          <div class="field"><label for="krAmount">Accommodation total (₦) *</label><input id="krAmount" type="number" min="1" step="0.01" required></div>
          <div class="field span3"><label for="krNotes">Reservation notes</label><textarea id="krNotes" rows="2"></textarea></div>
          <div class="field span3"><button class="gold" id="krCreate" type="submit">Save reservation</button></div>
        </form>
      </details>
      <h2>Reservation register</h2>
      <div class="tablewrap"><table><thead><tr><th>Reservation</th><th>Guest</th><th>Room</th><th>Stay</th><th>Accommodation</th><th>Verified paid</th><th>Status</th><th>Action</th></tr></thead><tbody id="krReservationRows"><tr><td colspan="8">Sign in to load reservations.</td></tr></tbody></table></div>
      <details class="compactDetails"><summary>Pending POS / Bank Transfer verification</summary>
        <p class="muted">Only Owner or Manager can verify a transfer or POS payment. The person who submitted it cannot approve it.</p>
        <div class="tablewrap"><table><thead><tr><th>Guest / Room</th><th>Amount</th><th>Method</th><th>Reference</th><th>Received by</th><th>Action</th></tr></thead><tbody id="krPendingRows"><tr><td colspan="6">No pending approvals loaded.</td></tr></tbody></table></div>
      </details>
      <div id="krPaymentModal" style="display:none;position:fixed;inset:0;background:#10182799;z-index:11000;align-items:center;justify-content:center;padding:16px">
        <form id="krPaymentForm" style="background:#fff;border-radius:12px;padding:20px;width:min(480px,100%);box-shadow:0 15px 45px #0004">
          <h2 style="margin-top:0">Record reservation payment</h2><p class="muted" id="krPaymentFor"></p>
          <div class="field"><label for="krPayAmount">Amount received (₦) *</label><input id="krPayAmount" type="number" min="1" step="0.01" required></div>
          <div class="field"><label for="krPayMethod">Payment method *</label><select id="krPayMethod" required><option value="Cash">Cash</option><option value="POS">POS</option><option value="Bank Transfer">Bank Transfer</option></select></div>
          <div class="field" id="krChannelWrap" style="display:none"><label for="krPayChannel">Transfer channel *</label><select id="krPayChannel"><option value="">Select channel</option><option>Moniepoint</option><option>BT</option></select></div>
          <div class="field"><label for="krPayReference">Payment reference</label><input id="krPayReference"></div>
          <div class="field"><label for="krEvidence">Evidence URL (optional)</label><input id="krEvidence" type="url" placeholder="https://..."></div>
          <p class="muted">Cash is recorded as received. POS and Bank Transfer stay pending until a different Manager or Owner verifies them.</p>
          <div class="actions"><button class="gold" type="submit">Submit payment</button><button class="secondary" type="button" id="krCancelPayment">Cancel</button></div>
        </form>
      </div>`;
    anchor.insertAdjacentElement('beforebegin', section);

    $('krRoom').addEventListener('change', updateAmount);
    $('krCheckin').addEventListener('change', updateAmount);
    $('krCheckout').addEventListener('change', updateAmount);
    $('krReservationForm').addEventListener('submit', createReservation);
    $('krPaymentForm').addEventListener('submit', submitPayment);
    $('krPayMethod').addEventListener('change', () => {
      $('krChannelWrap').style.display = $('krPayMethod').value === 'Bank Transfer' ? 'block' : 'none';
      if ($('krPayMethod').value !== 'Bank Transfer') $('krPayChannel').value = '';
    });
    $('krCancelPayment').addEventListener('click', closePayment);
    $('krReservationRows').addEventListener('click', reservationAction);
    $('krPendingRows').addEventListener('click', reviewAction);
    const today = new Date();
    $('krCheckin').value = localDate(today);
    $('krCheckout').value = localDate(new Date(today.getTime()+86400000));
    updateAmount();
  }

  function localDate(d) {
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }

  function updateAmount() {
    const room = rooms.find(r=>r[0] === $('krRoom').value);
    const start = new Date(($('krCheckin').value || '')+'T00:00:00');
    const end = new Date(($('krCheckout').value || '')+'T00:00:00');
    const nights = Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) ? Math.round((end-start)/86400000) : 0;
    if (room && nights > 0) $('krAmount').value = String(room[2]*nights);
  }

  function client() {
    if (!window.kcSupabase) throw new Error('Secure database connection is not ready. Refresh and sign in again.');
    return window.kcSupabase;
  }

  async function createReservation(event) {
    event.preventDefault();
    if (busy) return;
    const room = rooms.find(r=>r[0] === $('krRoom').value);
    const amount = Number($('krAmount').value);
    if (!room || !$('krGuest').value.trim()) return alert('Enter a guest name and select a room.');
    if (!$('krCheckin').value || !$('krCheckout').value || $('krCheckout').value <= $('krCheckin').value) return alert('Check-out must be after check-in.');
    if (!Number.isFinite(amount) || amount <= 0) return alert('Enter a valid accommodation amount.');
    const code = 'KCR-' + new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14);
    setBusy(true);
    try {
      const {error} = await client().rpc('kc_create_reservation',{
        p_reservation_code:code,p_guest_name:$('krGuest').value.trim(),
        p_guest_phone:$('krPhone').value.trim() || null,p_room_number:room[0],
        p_checkin_date:$('krCheckin').value,p_checkout_date:$('krCheckout').value,
        p_accommodation_amount:amount,p_notes:$('krNotes').value.trim() || null
      });
      if (error) throw error;
      $('kcReservationForm').reset();
      $('krCheckin').value=localDate(new Date());
      $('krCheckout').value=localDate(new Date(Date.now()+86400000));
      updateAmount();
      await refresh();
      alert('Reservation saved: '+code+'. The room is not occupied until verified payment and check-in.');
    } catch(e) { alert(e.message || 'Could not save reservation.'); }
    finally { setBusy(false); }
  }

  function setBusy(on) {
    busy=on;
    ['krCreate'].forEach(id=>{if($(id))$(id).disabled=on});
  }

  async function refresh() {
    if (!window.kcSupabase || !$('reservationEnginePanel')) return;
    const c=client();
    const [{data:reservations,error:rErr},{data:payments,error:pErr}] = await Promise.all([
      c.from('pms_reservations').select('*').order('created_at',{ascending:false}).limit(100),
      c.from('pms_reservation_payments').select('*').order('created_at',{ascending:false}).limit(500)
    ]);
    if (rErr) throw rErr;
    if (pErr) throw pErr;
    const profiles = window.kcCurrentProfile || null;
    const role = profiles?.role || '';
    const canOperate = ['owner','manager','receptionist'].includes(role);
    const formDetails = $('kcReservationForm')?.closest('details');
    if (formDetails) formDetails.style.display = canOperate ? '' : 'none';
    const byReservation = new Map();
    (payments||[]).forEach(p=>{
      const a=byReservation.get(p.reservation_id)||{verified:0,pending:0};
      if(p.status==='verified') a.verified+=Number(p.amount||0);
      if(p.status==='pending') a.pending+=Number(p.amount||0);
      byReservation.set(p.reservation_id,a);
    });
    $('krReservationRows').innerHTML = (reservations||[]).map(r=>{
      const paid=byReservation.get(r.id)||{verified:0,pending:0};
      let action='';
      if(canOperate && r.status==='reserved') action=`<button class="secondary" data-action="pay" data-id="${r.id}">Record payment</button> <button class="gold" data-action="checkin" data-id="${r.id}">Check in</button>`;
      else if(canOperate && r.status==='checked_in') action=`<button class="secondary" data-action="checkout" data-id="${r.id}">Check out</button>`;
      return `<tr><td>${esc(r.reservation_code)}</td><td>${esc(r.guest_name)}</td><td>${esc(r.room_number)}</td><td>${esc(r.checkin_date)} → ${esc(r.checkout_date)}</td><td>${money(r.accommodation_amount)}</td><td>${money(paid.verified)}${paid.pending?'<div class="muted">Pending: '+money(paid.pending)+'</div>':''}</td><td>${esc(r.status)}</td><td>${action||'—'}</td></tr>`;
    }).join('') || '<tr><td colspan="8">No reservations found.</td></tr>';
    const pending=(payments||[]).filter(p=>p.status==='pending' && p.payment_method!=='Cash');
    const resMap=new Map((reservations||[]).map(r=>[r.id,r]));
    $('krPendingRows').innerHTML = pending.map(p=>{
      const r=resMap.get(p.reservation_id)||{};
      const canReview=['owner','manager'].includes(role) && p.received_by!==window.kcAuthUserId;
      return `<tr><td>${esc(r.guest_name||'Guest')} / ${esc(r.room_number||'—')}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)} ${esc(p.transfer_channel||'')}</td><td>${esc(p.payment_reference||'—')}</td><td>${esc(p.received_by)}</td><td>${canReview?`<button class="gold" data-action="verify" data-id="${p.id}">Verify</button> <button class="secondary" data-action="reject" data-id="${p.id}">Reject</button>`:'Awaiting Manager / Owner'}</td></tr>`;
    }).join('') || '<tr><td colspan="6">No pending POS or Bank Transfer payments.</td></tr>';
  }

  async function reservationAction(event) {
    const btn=event.target.closest('button[data-action]');
    if(!btn || busy) return;
    const {action,id}=btn.dataset;
    try {
      if(action==='pay') {
        const {data,error}=await client().from('pms_reservations').select('*').eq('id',id).single();
        if(error) throw error;
        activeReservation=data;
        $('krPaymentFor').textContent=data.reservation_code+' · '+data.guest_name+' · Room '+data.room_number;
        $('krPayAmount').value='';
        $('krPayMethod').value='Cash';
        $('krPayChannel').value='';
        $('krPayReference').value='';
        $('krEvidence').value='';
        $('krChannelWrap').style.display='none';
        $('krPaymentModal').style.display='flex';
      } else if(action==='checkin') {
        if(!confirm('Check in this guest? The database will verify that 100% of accommodation charges have been paid and approved.')) return;
        setBusy(true);
        const {error}=await client().rpc('kc_check_in_reservation',{p_reservation_id:id});
        if(error) throw error;
        await refresh(); alert('Guest checked in successfully.');
      } else if(action==='checkout') {
        if(!confirm('Confirm guest checkout? Room availability still requires housekeeping clearance.')) return;
        setBusy(true);
        const {error}=await client().rpc('kc_check_out_reservation',{p_reservation_id:id});
        if(error) throw error;
        await refresh(); alert('Guest checked out. Room is not marked available until housekeeping clears it.');
      }
    } catch(e) { alert(e.message || 'Action could not be completed.'); }
    finally { setBusy(false); }
  }

  function closePayment() { activeReservation=null; $('krPaymentModal').style.display='none'; }

  async function submitPayment(event) {
    event.preventDefault();
    if(!activeReservation || busy) return;
    const amount=Number($('krPayAmount').value);
    const method=$('krPayMethod').value;
    const channel=$('krPayChannel').value;
    if(!Number.isFinite(amount)||amount<=0) return alert('Enter a payment amount greater than zero.');
    if(method==='Bank Transfer'&&!channel) return alert('Select Moniepoint or BT.');
    setBusy(true);
    try {
      const {error}=await client().rpc('kc_submit_reservation_payment',{
        p_reservation_id:activeReservation.id,p_amount:amount,p_payment_method:method,
        p_transfer_channel:method==='Bank Transfer'?channel:null,
        p_payment_reference:$('krPayReference').value.trim()||null,
        p_evidence_url:$('krEvidence').value.trim()||null
      });
      if(error) throw error;
      closePayment(); await refresh();
      alert(method==='Cash'?'Cash payment recorded as received.':'Payment submitted and marked pending. A different Manager or Owner must verify it.');
    } catch(e) { alert(e.message || 'Payment could not be submitted.'); }
    finally { setBusy(false); }
  }

  async function reviewAction(event) {
    const btn=event.target.closest('button[data-action]');
    if(!btn || busy) return;
    const decision=btn.dataset.action;
    if(!['verify','reject'].includes(decision)) return;
    const note=prompt(decision==='verify'?'Optional verification note:':'Reason for rejecting this payment:','');
    if(note===null) return;
    if(decision==='reject'&&!note.trim()) return alert('Enter a reason for rejecting the payment.');
    if(!confirm((decision==='verify'?'Verify':'Reject')+' this payment? This decision is retained in the audit history and cannot be silently changed.')) return;
    setBusy(true);
    try {
      const {error}=await client().rpc('kc_review_reservation_payment',{
        p_payment_id:btn.dataset.id,p_decision:decision==='verify'?'verified':'rejected',p_note:note.trim()||null
      });
      if(error) throw error;
      await refresh();
      alert('Payment '+(decision==='verify'?'verified':'rejected')+'.');
    } catch(e) { alert(e.message || 'Payment review failed.'); }
    finally { setBusy(false); }
  }

  function esc(v) { return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

  window.addEventListener('kc:staff-ready', async e=>{
    mount();
    window.kcCurrentProfile=e.detail?.profile||null;
    window.kcAuthUserId=e.detail?.userId||null;
    try { await refresh(); } catch(err) { $('krReservationRows').innerHTML='<tr><td colspan="8">Database workflow unavailable: '+esc(err.message)+' — confirm migration 004 is applied.</td></tr>'; }
  });
  window.addEventListener('kc:staff-logout',()=>{if($('krReservationRows'))$('krReservationRows').innerHTML='<tr><td colspan="8">Sign in to load reservations.</td></tr>';});
  window.addEventListener('kc:supabase-ready',()=>mount());
})();
