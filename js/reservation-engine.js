// K&C Royal Suite — reservation and guest folio workflow on existing Supabase tables.
(() => {
  const $ = id => document.getElementById(id);
  const money = n => '₦' + Number(n || 0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let rooms=[], reservations=[], guests=[], payments=[], stays=[], charges=[], folioPayments=[], tasks=[];
  let activeReservation=null, busy=false, role='', staffId=null, authId=null;

  function client(){
    if(!window.kcSupabase) throw new Error('Secure database connection is not ready. Refresh and sign in again.');
    return window.kcSupabase;
  }
  function localDate(d){return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}
  function setBusy(v){busy=v;document.querySelectorAll('#reservationEnginePanel button').forEach(b=>b.disabled=v);}

  function mount(){
    if($('reservationEnginePanel') || !$('paymentForm')) return;
    const section=document.createElement('section');
    section.className='panel'; section.id='reservationEnginePanel';
    section.innerHTML=`
      <div class="todayHead"><div><h2>Reservations, Check-in & Guest Folio</h2><p class="muted">Reservations are separate from check-in. Full confirmed accommodation payment is required before check-in.</p></div><span class="pill">Cloud database</span></div>
      <div class="notice" style="margin-top:10px">Use this Guest Folio for restaurant, swimming and other charges during an active stay. Old browser-only receipts are not automatically included in the cloud folio.</div>
      <details class="compactDetails" open id="krCreateDetails">
        <summary>Create reservation</summary>
        <form id="krReservationForm" class="grid" style="margin-top:12px">
          <div class="field"><label for="krGuest">Guest full name *</label><input id="krGuest" required></div>
          <div class="field"><label for="krPhone">Phone number</label><input id="krPhone" inputmode="tel"></div>
          <div class="field"><label for="krRoom">Room *</label><select id="krRoom" required><option value="">Loading rooms…</option></select></div>
          <div class="field"><label for="krCheckin">Arrival date *</label><input id="krCheckin" type="date" required></div>
          <div class="field"><label for="krCheckout">Departure date *</label><input id="krCheckout" type="date" required></div>
          <div class="field"><label for="krAdults">Adults</label><input id="krAdults" type="number" min="1" value="1" required></div>
          <div class="field"><label for="krChildren">Children</label><input id="krChildren" type="number" min="0" value="0" required></div>
          <div class="field"><label for="krAmount">Accommodation total</label><input id="krAmount" readonly></div>
          <div class="field span3"><label for="krNotes">Notes</label><textarea id="krNotes" rows="2"></textarea></div>
          <div class="field span3"><button class="gold" type="submit" id="krCreate">Save reservation</button></div>
        </form>
      </details>
      <h2>Reservation register</h2>
      <div class="tablewrap"><table><thead><tr><th>Code</th><th>Guest</th><th>Room</th><th>Dates</th><th>Accommodation</th><th>Confirmed paid</th><th>Pending</th><th>Status</th><th>Action</th></tr></thead><tbody id="krReservationRows"><tr><td colspan="9">Sign in to load reservations.</td></tr></tbody></table></div>
      <h2>Recent accommodation payment receipts</h2><div class="tablewrap"><table><thead><tr><th>Receipt</th><th>Reservation</th><th>Amount</th><th>Method</th><th>Status</th><th>Received by</th><th>Verified by</th></tr></thead><tbody id="krPaymentHistoryRows"></tbody></table></div>\n      <details class="compactDetails"><summary>Pending accommodation POS / transfer verification</summary>
        <div class="tablewrap"><table><thead><tr><th>Receipt</th><th>Guest / room</th><th>Amount</th><th>Method / channel</th><th>Reference</th><th>Received by</th><th>Action</th></tr></thead><tbody id="krPendingRows"></tbody></table></div>
      </details>
      <h2>In-house guest folios</h2>
      <div class="tablewrap"><table><thead><tr><th>Guest / room</th><th>Stay</th><th>Extra charges</th><th>Confirmed paid</th><th>Balance</th><th>Actions</th></tr></thead><tbody id="krFolioRows"><tr><td colspan="6">No in-house guests loaded.</td></tr></tbody></table></div>
      <h2>Guest folio payment receipts</h2><div class="tablewrap"><table><thead><tr><th>Receipt</th><th>Stay</th><th>Amount</th><th>Method</th><th>Status</th><th>Received by</th><th>Verified by</th></tr></thead><tbody id="krFolioHistoryRows"></tbody></table></div>\n      <details class="compactDetails"><summary>Pending folio POS / transfer verification</summary>
        <div class="tablewrap"><table><thead><tr><th>Receipt</th><th>Amount</th><th>Method</th><th>Received by</th><th>Action</th></tr></thead><tbody id="krFolioPendingRows"></tbody></table></div>
      </details>
      <details class="compactDetails"><summary>Housekeeping clearance</summary>
        <p class="muted">A checked-out room stays unavailable until an Owner or Manager approves the inspection.</p>
        <div class="tablewrap"><table><thead><tr><th>Room</th><th>Task status</th><th>Created</th><th>Action</th></tr></thead><tbody id="krHousekeepingRows"></tbody></table></div>
      </details>
    `;
    $('paymentForm').insertAdjacentElement('beforebegin',section);
    $('krReservationForm').addEventListener('submit',createReservation);
    ['krRoom','krCheckin','krCheckout'].forEach(id=>$(id).addEventListener('change',updateAmount));
    $('krReservationRows').addEventListener('click',reservationAction);
    $('krPendingRows').addEventListener('click',event=>reviewTableAction(event,'accommodation'));
    $('krFolioRows').addEventListener('click',folioAction);
    $('krFolioPendingRows').addEventListener('click',event=>reviewTableAction(event,'folio'));
    $('krHousekeepingRows').addEventListener('click',clearHousekeeping);
    const today=new Date();
    $('krCheckin').value=localDate(today);
    $('krCheckout').value=localDate(new Date(today.getTime()+86400000));
    loadRooms().catch(showError);
  }

  async function loadRooms(){
    const {data,error}=await client().from('rooms').select('id,room_number,room_type,nightly_rate,occupancy_status,housekeeping_status,is_active').eq('is_active',true).order('room_number');
    if(error) throw error;
    rooms=data||[];
    $('krRoom').innerHTML='<option value="">Select room</option>'+rooms.map(r=>`<option value="${esc(r.id)}">${esc(r.room_number)} — ${esc(r.room_type)} (${money(r.nightly_rate)}/night)</option>`).join('');
    updateAmount();
  }
  function renderRoomOptions(){
    const select=$('krRoom');
    if(!select)return;
    const selected=select.value;
    select.innerHTML='<option value="">Select room</option>'+rooms.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.room_number)+' — '+esc(r.room_type)+' ('+money(r.nightly_rate)+'/night)</option>').join('');
    if(rooms.some(r=>r.id===selected))select.value=selected;
  }
  function updateAmount(){
    const room=rooms.find(r=>r.id===$('krRoom')?.value);
    const start=new Date(($('krCheckin')?.value||'')+'T00:00:00');
    const end=new Date(($('krCheckout')?.value||'')+'T00:00:00');
    const nights=Math.round((end-start)/86400000);
    $('krAmount').value=room&&nights>0?money(Number(room.nightly_rate)*nights):'';
  }

  async function createReservation(event){
    event.preventDefault(); if(busy)return;
    const room=rooms.find(r=>r.id===$('krRoom').value);
    if(!room)return alert('Select a room.');
    if(!$('krGuest').value.trim())return alert('Enter the guest name.');
    if($('krCheckout').value<=$('krCheckin').value)return alert('Departure must be after arrival.');
    const code='KCR-'+new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14)+'-'+Math.random().toString(36).slice(2,5).toUpperCase();
    setBusy(true);
    try{
      const {error}=await client().rpc('kc_create_reservation',{
        p_reservation_code:code,p_guest_name:$('krGuest').value.trim(),p_guest_phone:$('krPhone').value.trim()||null,
        p_room_number:room.room_number,p_checkin_date:$('krCheckin').value,p_checkout_date:$('krCheckout').value,
        p_adults:Number($('krAdults').value||1),p_children:Number($('krChildren').value||0),p_notes:$('krNotes').value.trim()||null
      });
      if(error)throw error;
      $('krReservationForm').reset();
      $('krCheckin').value=localDate(new Date());$('krCheckout').value=localDate(new Date(Date.now()+86400000));$('krAdults').value='1';$('krChildren').value='0';updateAmount();
      await refresh();alert('Reservation saved: '+code+'. The room is not occupied until check-in.');
    }catch(e){alert(e.message||'Could not save reservation.');}
    finally{setBusy(false);}
  }

  async function refresh(){
    if(!window.kcSupabase||!$('reservationEnginePanel'))return;
    const c=client();
    const results=await Promise.all([
      c.from('reservations').select('*').order('created_at',{ascending:false}).limit(200),
      c.from('guests').select('id,full_name,phone,guest_code'),
      c.from('rooms').select('id,room_number,room_type,nightly_rate,occupancy_status,housekeeping_status,is_active'),
      c.from('payments').select('id,receipt_number,reservation_id,amount,payment_type,payment_method,payment_status,transaction_reference,received_by,verified_by,payment_notes,created_at').order('created_at',{ascending:false}).limit(1000),
      c.from('guest_stays').select('*').order('actual_check_in',{ascending:false}).limit(200),
      c.from('guest_folio_charges').select('*').order('created_at',{ascending:false}).limit(1000),
      c.from('guest_folio_payments').select('*').order('created_at',{ascending:false}).limit(1000),
      c.from('housekeeping_tasks').select('*').order('created_at',{ascending:false}).limit(200)
    ]);
    for(const x of results)if(x.error)throw x.error;
    [reservations,guests,rooms,payments,stays,charges,folioPayments,tasks]=results.map(x=>x.data||[]);
    renderRoomOptions();
    render();
  }

  function render(){
    const guestMap=new Map(guests.map(g=>[g.id,g]));
    const roomMap=new Map(rooms.map(r=>[r.id,r]));
    const paidBy=new Map();
    payments.forEach(p=>{
      if(!['deposit','balance','settlement'].includes(p.payment_type))return;
      const a=paidBy.get(p.reservation_id)||{confirmed:0,pending:0};
      if(p.payment_status==='confirmed')a.confirmed+=Number(p.amount);
      if(p.payment_status==='pending')a.pending+=Number(p.amount);
      paidBy.set(p.reservation_id,a);
    });
    $('krReservationRows').innerHTML=reservations.map(r=>{
      const g=guestMap.get(r.guest_id)||{}, room=roomMap.get(r.room_id)||{}, paid=paidBy.get(r.id)||{confirmed:0,pending:0};
      let actions='';
      if(['owner','manager','receptionist'].includes(role)&&['pending','confirmed'].includes(r.reservation_status))actions=`<button class="secondary" data-action="pay" data-id="${r.id}">Payment</button> <button class="gold" data-action="checkin" data-id="${r.id}">Check in</button>`;
      else if(r.reservation_status==='checked_in')actions='<span class="muted">See folio below</span>';
      return `<tr><td>${esc(r.reservation_code)}</td><td>${esc(g.full_name||'Guest')}</td><td>${esc(room.room_number||'—')}</td><td>${esc(r.check_in_date)} → ${esc(r.check_out_date)}</td><td>${money(r.total_amount)}</td><td>${money(paid.confirmed)}</td><td>${money(paid.pending)}</td><td>${esc(r.reservation_status)}</td><td>${actions||'—'}</td></tr>`;
    }).join('')||'<tr><td colspan="9">No reservations found.</td></tr>';

    $('krPaymentHistoryRows').innerHTML=payments.slice(0,100).map(p=>{
      const r=reservations.find(x=>x.id===p.reservation_id);
      return `<tr><td>${esc(p.receipt_number||'—')}</td><td>${esc(r?.reservation_code||'—')}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)}</td><td>${esc(p.payment_status)}</td><td>${esc(p.received_by||'—')}</td><td>${esc(p.verified_by||'—')}</td></tr>`;
    }).join('')||'<tr><td colspan="7">No accommodation payments recorded.</td></tr>';

    const pending=payments.filter(p=>p.payment_status==='pending'&&p.payment_method!=='cash');
    $('krPendingRows').innerHTML=pending.map(p=>{
      const r=reservations.find(x=>x.id===p.reservation_id),g=guestMap.get(r?.guest_id),room=roomMap.get(r?.room_id);
      const can=['owner','manager'].includes(role)&&p.received_by!==staffId;
      return `<tr><td>${esc(p.receipt_number||'—')}</td><td>${esc(g?.full_name||'Guest')} / ${esc(room?.room_number||'—')}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)} <span class="muted">${esc(p.payment_notes||'')}</span></td><td>${esc(p.transaction_reference||'—')}</td><td>${esc(p.received_by||'—')}</td><td>${can?`<button class="gold" data-action="verify" data-id="${p.id}">Verify</button> <button class="secondary" data-action="reject" data-id="${p.id}">Reject</button>`:'Awaiting another Manager / Owner'}</td></tr>`;
    }).join('')||'<tr><td colspan="7">No pending accommodation payments.</td></tr>';

    const active=stays.filter(s=>s.stay_status==='checked_in');
    $('krFolioRows').innerHTML=active.map(s=>{
      const g=guestMap.get(s.guest_id)||{},room=roomMap.get(s.room_id)||{};
      const ch=charges.filter(x=>x.stay_id===s.id&&x.charge_status==='active').reduce((a,x)=>a+Number(x.total_amount),0);
      const pay=folioPayments.filter(x=>x.stay_id===s.id&&x.payment_status==='confirmed').reduce((a,x)=>a+Number(x.amount),0);
      const due=Math.max(0,ch-pay);
      const folioActions=['owner','manager','receptionist'].includes(role)?`<button class="secondary" data-action="charge" data-id="${s.id}">Add charge</button> <button class="secondary" data-action="folioPay" data-id="${s.id}">Record payment</button> <button class="gold" data-action="checkout" data-id="${s.reservation_id}">Check out</button>`:'Read only';
      return `<tr><td>${esc(g.full_name||'Guest')} / Room ${esc(room.room_number||'—')}</td><td>${esc(s.stay_number||s.id.slice(0,8))}</td><td>${money(ch)}</td><td>${money(pay)}</td><td class="${due>0?'danger':'good'}">${money(due)}</td><td>${folioActions}</td></tr>`;
    }).join('')||'<tr><td colspan="6">No guests currently checked in.</td></tr>';

    $('krFolioHistoryRows').innerHTML=folioPayments.slice(0,100).map(p=>{
      const s=stays.find(x=>x.id===p.stay_id);
      return `<tr><td>${esc(p.receipt_number)}</td><td>${esc(s?.stay_number||s?.id?.slice(0,8)||'—')}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)} ${esc(p.transfer_channel||'')}</td><td>${esc(p.payment_status)}</td><td>${esc(p.received_by||'—')}</td><td>${esc(p.verified_by||'—')}</td></tr>`;
    }).join('')||'<tr><td colspan="7">No guest folio payments recorded.</td></tr>';

    const fp=folioPayments.filter(p=>p.payment_status==='pending');
    $('krFolioPendingRows').innerHTML=fp.map(p=>`<tr><td>${esc(p.receipt_number)}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)} ${esc(p.transfer_channel||'')}</td><td>${esc(p.received_by)}</td><td>${['owner','manager'].includes(role)&&p.received_by!==staffId?`<button class="gold" data-action="verifyFolio" data-id="${p.id}">Verify</button> <button class="secondary" data-action="rejectFolio" data-id="${p.id}">Reject</button>`:'Awaiting another Manager / Owner'}</td></tr>`).join('')||'<tr><td colspan="5">No pending folio payments.</td></tr>';

    const pendingTasks=tasks.filter(t=>t.task_status!=='ready');
    $('krHousekeepingRows').innerHTML=pendingTasks.map(t=>{
      const room=roomMap.get(t.room_id)||{};
      return `<tr><td>${esc(room.room_number||'—')}</td><td>${esc(t.task_status)}</td><td>${esc(t.created_at||'')}</td><td>${['owner','manager'].includes(role)?`<button class="gold" data-action="clear" data-id="${t.id}">Approve ready</button>`:'Awaiting Manager / Owner'}</td></tr>`;
    }).join('')||'<tr><td colspan="4">No rooms awaiting housekeeping clearance.</td></tr>';
    $('krCreateDetails').style.display=['owner','manager','receptionist'].includes(role)?'':'none';
  }

  async function reservationAction(event){
    const b=event.target.closest('button[data-action]');if(!b||busy)return;
    const {action,id}=b.dataset;
    try{
      if(action==='pay'){
        const r=reservations.find(x=>x.id===id);if(!r)return;
        const amount=prompt('Enter accommodation payment amount (₦):');if(amount===null)return;
        const method=prompt('Payment method: CASH, POS, MONIEPOINT or BT:','CASH');if(method===null)return;
        const m=method.trim().toLowerCase();let channel=null;
        if(['moniepoint','bt','transfer'].includes(m)){channel=m==='moniepoint'?'Moniepoint':'BT';}
        const ref=prompt('Payment reference (optional):','');if(ref===null)return;
        setBusy(true);
        const {error}=await client().rpc('kc_submit_reservation_payment',{p_reservation_id:id,p_amount:Number(amount),p_payment_method:m,p_transfer_channel:channel,p_payment_reference:ref||null,p_notes:null});
        if(error)throw error;await refresh();alert(m==='cash'?'Cash recorded as received.':'Payment is pending until another Owner or Manager verifies it.');
      }else if(action==='checkin'){
        if(!confirm('Check in this guest? The system will require 100% confirmed accommodation payment and a vacant, ready room.'))return;
        setBusy(true);const {error}=await client().rpc('kc_check_in_reservation',{p_reservation_id:id});if(error)throw error;await refresh();alert('Guest checked in.');
      }
    }catch(e){alert(e.message||'Action failed.');}
    finally{setBusy(false);}
  }

  async function folioAction(event){
    const b=event.target.closest('button[data-action]');if(!b||busy)return;
    const {action,id}=b.dataset;
    try{
      if(action==='charge'){
        const type=prompt('Charge type: restaurant, swimming, room_service, mini_bar, other or damage:','restaurant');if(type===null)return;
        const desc=prompt('Description of charge:','');if(desc===null||!desc.trim())return alert('Enter a description.');
        const amount=prompt('Charge amount (₦):','');if(amount===null)return;
        const qty=prompt('Quantity:','1');if(qty===null)return;
        setBusy(true);const {error}=await client().rpc('kc_add_guest_folio_charge',{p_stay_id:id,p_charge_type:type.trim().toLowerCase(),p_description:desc.trim(),p_amount:Number(amount),p_quantity:Number(qty)});
        if(error)throw error;await refresh();alert('Guest folio charge added.');
      }else if(action==='folioPay'){
        const amount=prompt('Amount received for guest folio (₦):','');if(amount===null)return;
        const method=prompt('Payment method: CASH, POS, MONIEPOINT or BT:','CASH');if(method===null)return;
        const m=method.trim().toLowerCase();let channel=null;if(['moniepoint','bt','transfer'].includes(m))channel=m==='moniepoint'?'Moniepoint':'BT';
        const ref=prompt('Payment reference (optional):','');if(ref===null)return;
        setBusy(true);const {error}=await client().rpc('kc_submit_guest_folio_payment',{p_stay_id:id,p_amount:Number(amount),p_payment_method:m,p_transfer_channel:channel,p_reference:ref||null,p_notes:null});
        if(error)throw error;await refresh();alert(m==='cash'?'Cash folio payment recorded.':'Folio payment awaits verification by another Owner or Manager.');
      }else if(action==='checkout'){
        if(!confirm('Check out this guest? Checkout will be blocked if any guest folio charge remains unpaid. The room will then go to housekeeping.'))return;
        setBusy(true);const {error}=await client().rpc('kc_check_out_reservation',{p_reservation_id:id});if(error)throw error;await refresh();alert('Guest checked out. Room is dirty and unavailable until housekeeping approval.');
      }
    }catch(e){alert(e.message||'Folio action failed.');}
    finally{setBusy(false);}
  }

  async function reviewTableAction(event,kind){
    const b=event.target.closest('button[data-action]');if(!b||busy)return;
    const action=b.dataset.action;const decision=action==='verify'?'confirmed':'voided';
    const note=prompt(action==='verify'?'Optional verification note:':'Reason for rejecting this payment:','');if(note===null)return;
    if(action==='reject'&&!note.trim())return alert('Enter a rejection reason.');
    if(!confirm('Confirm '+(action==='verify'?'payment verification':'payment rejection')+'?'))return;
    setBusy(true);
    try{
      const fn=kind==='folio'?'kc_review_guest_folio_payment':'kc_review_reservation_payment';
      const {error}=await client().rpc(fn,kind==='folio'?{p_payment_id:b.dataset.id,p_decision:decision,p_note:note.trim()||null}:{p_payment_id:b.dataset.id,p_decision:decision,p_note:note.trim()||null});
      if(error)throw error;await refresh();alert('Payment review saved.');
    }catch(e){alert(e.message||'Payment review failed.');}
    finally{setBusy(false);}
  }

  async function clearHousekeeping(event){
    const b=event.target.closest('button[data-action="clear"]');if(!b||busy)return;
    const note=prompt('Inspection notes (optional):','');if(note===null)return;
    if(!confirm('Approve this room as clean and ready for the next guest?'))return;
    setBusy(true);
    try{const {error}=await client().rpc('kc_clear_housekeeping_task',{p_task_id:b.dataset.id,p_notes:note||null});if(error)throw error;await refresh();alert('Room marked ready.');}
    catch(e){alert(e.message||'Housekeeping clearance failed.');}
    finally{setBusy(false);}
  }

  // Prevent the legacy browser-only receipt form from bypassing the cloud folio for an in-house guest.
  window.kcBeforeLegacyReceiptSave = async function(receipt){
    if(!receipt?.room || !receipt?.guest) return true;
    try{
      if(!stays.length) await refresh();
      const room=rooms.find(x=>String(x.room_number)===String(receipt.room));
      if(!room) return true;
      await refresh();
      const active=stays.find(s=>s.stay_status==='checked_in' && s.room_id===room.id);
      const receiptGuest=String(receipt.guest).trim().toLowerCase();
      const linkedReservation=reservations.find(r=>r.room_id===room.id&&['pending','confirmed','checked_in'].includes(r.reservation_status)&&String(guests.find(g=>g.id===r.guest_id)?.full_name||'').trim().toLowerCase()===receiptGuest);
      if(active||linkedReservation){
        const registeredGuest=active?(guests.find(x=>x.id===active.guest_id)?.full_name||'the in-house guest'):(guests.find(g=>g.id===linkedReservation.guest_id)?.full_name||'the reserved guest');
        alert('Room '+receipt.room+' is linked to '+registeredGuest+'. Use the Reservation Payment or Guest Folio controls above. The legacy receipt was not saved, so the cloud reservation and guest balance remain accurate.');
        return false;
      }
      return true;
    }catch(error){
      alert('Could not confirm whether this guest is checked in. The receipt was not saved. Please refresh and try again. '+(error?.message||''));
      return false;
    }
  };

  function showError(e){
    const row=$('krReservationRows');if(row)row.innerHTML='<tr><td colspan="9">Could not load cloud reservations: '+esc(e.message)+' . Confirm migration 004 is applied after review.</td></tr>';
  }

  window.addEventListener('kc:staff-ready',async e=>{
    mount();role=e.detail?.profile?.role||'';staffId=e.detail?.profile?.id||null;authId=e.detail?.userId||null;
    try{await refresh();}catch(err){showError(err);}
  });
  window.addEventListener('kc:staff-logout',()=>{
    role='';staffId=null;authId=null;
    if($('krReservationRows'))$('krReservationRows').innerHTML='<tr><td colspan="9">Sign in to load reservations.</td></tr>';
    if($('krFolioRows'))$('krFolioRows').innerHTML='<tr><td colspan="6">Sign in to load guest folios.</td></tr>';
  });
  window.addEventListener('kc:supabase-ready',()=>mount());
})();