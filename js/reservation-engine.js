// K&C Royal Suite — reservation and guest folio workflow on existing Supabase tables.
(() => {
  const $ = id => document.getElementById(id);
  const money = n => '₦' + Number(n || 0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let rooms=[], reservations=[], guests=[], payments=[], stays=[], charges=[], folioPayments=[], tasks=[], requestedDashboardRoom=null;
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
          <div class="field"><label for="krAddress">Home address</label><textarea id="krAddress" rows="2" autocomplete="street-address"></textarea></div>
          <div class="field"><label for="krEmergencyName">Emergency contact name</label><input id="krEmergencyName" autocomplete="name"></div>
          <div class="field"><label for="krEmergencyPhone">Emergency contact phone</label><input id="krEmergencyPhone" inputmode="tel" autocomplete="tel"></div>
          <div class="field"><label for="krEmergencyRelation">Relationship to guest</label><input id="krEmergencyRelation" placeholder="e.g. Spouse, parent"></div>
          <div class="field"><label for="krRoom">Room *</label><select id="krRoom" required><option value="">Loading rooms…</option></select></div>
          <div class="field"><label for="krCheckin">Arrival date *</label><input id="krCheckin" type="date" required></div>
          <div class="field"><label for="krCheckout">Departure date *</label><input id="krCheckout" type="date" required></div>
          <div class="field"><label for="krAdults">Adults</label><input id="krAdults" type="number" min="1" value="1" required></div>
          <div class="field"><label for="krChildren">Children</label><input id="krChildren" type="number" min="0" value="0" required></div>
          <div class="field"><label for="krAmount">Accommodation total</label><input id="krAmount" readonly></div>
          <div class="field span3"><label for="krNotes">Notes</label><textarea id="krNotes" rows="2"></textarea></div>
          <div class="field span3"><button class="gold" type="submit" id="krCreate">Save & collect payment</button></div>
        </form>
      </details>
      <h2>Reservation register</h2>
      <div class="tablewrap"><table><thead><tr><th>Code</th><th>Guest</th><th>Home address</th><th>Emergency contact</th><th>Room</th><th>Dates</th><th>Accommodation</th><th>Confirmed paid</th><th>Balance due</th><th>Status</th><th>Action</th></tr></thead><tbody id="krReservationRows"><tr><td colspan="11">Sign in to load reservations.</td></tr></tbody></table></div>
      <h2>Recent accommodation payment receipts</h2><div class="tablewrap"><table><thead><tr><th>Receipt</th><th>Reservation</th><th>Amount</th><th>Method</th><th>Status</th><th>Received by</th><th>Confirmation</th></tr></thead><tbody id="krPaymentHistoryRows"></tbody></table></div>
      <h2>In-house guest folios</h2>
      <div class="tablewrap"><table><thead><tr><th>Guest / room</th><th>Stay</th><th>Extra charges</th><th>Confirmed paid</th><th>Balance</th><th>Actions</th></tr></thead><tbody id="krFolioRows"><tr><td colspan="6">No in-house guests loaded.</td></tr></tbody></table></div>
      <h2>Guest folio payment receipts</h2><div class="tablewrap"><table><thead><tr><th>Receipt</th><th>Stay</th><th>Amount</th><th>Method</th><th>Status</th><th>Received by</th><th>Verified by</th><th>Receipt copy</th></tr></thead><tbody id="krFolioHistoryRows"></tbody></table></div>\n      <details class="compactDetails"><summary>Pending folio POS / transfer verification</summary>
        <div class="tablewrap"><table><thead><tr><th>Receipt</th><th>Amount</th><th>Method</th><th>Received by</th><th>Action</th></tr></thead><tbody id="krFolioPendingRows"></tbody></table></div>
      </details>
      <details class="compactDetails"><summary>Housekeeping clearance</summary>
        <p class="muted">A checked-out room stays unavailable until an Owner or Manager approves the inspection.</p>
        <div class="tablewrap"><table><thead><tr><th>Room</th><th>Task status</th><th>Created</th><th>Action</th></tr></thead><tbody id="krHousekeepingRows"></tbody></table></div>
      </details>
    `;
    $('paymentForm').insertAdjacentElement('beforebegin',section);
    window.dispatchEvent(new CustomEvent('kc:reservation-engine-mounted'));
    $('krReservationForm').addEventListener('submit',createReservation);
    window.addEventListener('kc:dashboard-room-select',event=>selectDashboardRoom(event.detail?.roomNumber));
    ['krRoom','krCheckin','krCheckout'].forEach(id=>$(id).addEventListener('change',updateAmount));
    $('krReservationRows').addEventListener('click',reservationAction);
    $('krFolioHistoryRows').addEventListener('click',reprintFolioPayment);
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
    if(requestedDashboardRoom!==null)selectDashboardRoom(requestedDashboardRoom);
    updateAmount();
  }
  function selectDashboardRoom(roomNumber){
    if(roomNumber===undefined||roomNumber===null)return;
    requestedDashboardRoom=String(roomNumber);
    const selected=rooms.find(r=>String(r.room_number)===requestedDashboardRoom);
    if(!selected)return;
    $('krRoom').value=selected.id;
    requestedDashboardRoom=null;
    $('krCreateDetails').open=true;
    updateAmount();
    $('krCreateDetails').scrollIntoView({behavior:'smooth',block:'start'});
    $('krGuest').focus({preventScroll:true});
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
      const {data:newId,error}=await client().rpc('kc_create_reservation',{
        p_reservation_code:code,p_guest_name:$('krGuest').value.trim(),p_guest_phone:$('krPhone').value.trim()||null,
        p_room_number:room.room_number,p_checkin_date:$('krCheckin').value,p_checkout_date:$('krCheckout').value,
        p_adults:Number($('krAdults').value||1),p_children:Number($('krChildren').value||0),p_notes:$('krNotes').value.trim()||null,
        p_guest_address:$('krAddress').value.trim()||null,
        p_emergency_contact_name:$('krEmergencyName').value.trim()||null,
        p_emergency_contact_phone:$('krEmergencyPhone').value.trim()||null,
        p_emergency_contact_relationship:$('krEmergencyRelation').value.trim()||null
      });
      if(error)throw error;
      $('krReservationForm').reset();
      $('krCheckin').value=localDate(new Date());$('krCheckout').value=localDate(new Date(Date.now()+86400000));$('krAdults').value='1';$('krChildren').value='0';updateAmount();
      await refresh();openPayment(newId);
    }catch(e){alert(e.message||'Could not save reservation.');}
    finally{setBusy(false);}
  }

  async function refresh(){
    if(!window.kcSupabase||!$('reservationEnginePanel'))return;
    const c=client();
    const results=await Promise.all([
      c.from('reservations').select('*').order('created_at',{ascending:false}).limit(200),
      c.from('guests').select('id,full_name,phone,guest_code,home_address,emergency_contact_name,emergency_contact_phone,emergency_contact_relationship'),
      c.from('rooms').select('id,room_number,room_type,nightly_rate,occupancy_status,housekeeping_status,is_active'),
      c.from('payments').select('id,receipt_number,reservation_id,amount,payment_type,payment_method,payment_status,transaction_reference,received_by,verified_by,payment_notes,created_at').order('created_at',{ascending:false}).limit(1000),
      c.from('guest_stays').select('*').order('actual_check_in',{ascending:false}).limit(200),
      c.from('guest_folio_charges').select('*').order('created_at',{ascending:false}).limit(1000),
      c.from('guest_folio_payments').select('*').order('created_at',{ascending:false}).limit(1000),
      c.from('housekeeping_tasks').select('*').order('created_at',{ascending:false}).limit(200)
    ]);
    for(const x of results)if(x.error)throw x.error;
    [reservations,guests,rooms,payments,stays,charges,folioPayments,tasks]=results.map(x=>x.data||[]);
    window.dispatchEvent(new CustomEvent('kc:cloud-sales-updated',{detail:{payments,folioPayments,reservations}}));
    renderRoomOptions();
    render();
  }

  function render(){
    const guestMap=new Map(guests.map(g=>[g.id,g]));
    const roomMap=new Map(rooms.map(r=>[r.id,r]));
    const paidBy=new Map();
    payments.forEach(p=>{
      if(!['deposit','balance','settlement'].includes(p.payment_type))return;
      const a=paidBy.get(p.reservation_id)||{confirmed:0};
      if(p.payment_status==='confirmed')a.confirmed+=Number(p.amount);
      paidBy.set(p.reservation_id,a);
    });
    $('krReservationRows').innerHTML=reservations.map(r=>{
      const g=guestMap.get(r.guest_id)||{}, room=roomMap.get(r.room_id)||{}, paid=paidBy.get(r.id)||{confirmed:0};
      let actions='';
      if(['owner','manager','receptionist'].includes(role)&&['pending','confirmed'].includes(r.reservation_status))actions=`<button class="secondary" data-action="pay" data-id="${r.id}">Payment</button> <button class="gold" data-action="checkin" data-id="${r.id}">Check in</button>`;
      if(['owner','manager'].includes(role)&&['pending','confirmed'].includes(r.reservation_status))actions+=` <button class="secondary" data-action="cancel" data-id="${r.id}">Cancel</button>`;
      else if(r.reservation_status==='checked_in')actions='<span class="muted">See folio below</span>';
      const emergency=[g.emergency_contact_name,g.emergency_contact_relationship,g.emergency_contact_phone].filter(Boolean).map(esc).join(' · ')||'—';
      return `<tr><td>${esc(r.reservation_code)}</td><td>${esc(g.full_name||'Guest')}<br><span class="muted">${esc(g.phone||'')}</span></td><td>${esc(g.home_address||'—')}</td><td>${emergency}</td><td>${esc(room.room_number||'—')}</td><td>${esc(r.check_in_date)} → ${esc(r.check_out_date)}</td><td>${money(r.total_amount)}</td><td>${money(paid.confirmed)}</td><td>${money(Math.max(0,Number(r.total_amount)-paid.confirmed))}</td><td>${esc(r.reservation_status)}</td><td>${actions||'—'}</td></tr>`;
    }).join('')||'<tr><td colspan="11">No reservations found.</td></tr>';

    $('krPaymentHistoryRows').innerHTML=payments.slice(0,100).map(p=>{
      const r=reservations.find(x=>x.id===p.reservation_id);
      return `<tr><td>${esc(p.receipt_number||'—')}</td><td>${esc(r?.reservation_code||'—')}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)}</td><td>${esc(p.payment_status)}</td><td>${esc(p.received_by||'—')}</td><td>${p.payment_status==='confirmed'?'Automatic':''}</td></tr>`;
    }).join('')||'<tr><td colspan="7">No accommodation payments recorded.</td></tr>';

    const active=stays.filter(s=>s.stay_status==='checked_in');
    $('krFolioRows').innerHTML=active.map(s=>{
      const g=guestMap.get(s.guest_id)||{},room=roomMap.get(s.room_id)||{};
      const ch=charges.filter(x=>x.stay_id===s.id&&x.charge_status==='active').reduce((a,x)=>a+Number(x.total_amount),0);
      const pay=folioPayments.filter(x=>x.stay_id===s.id&&x.payment_status==='confirmed').reduce((a,x)=>a+Number(x.amount),0);
      const due=Math.max(0,ch-pay);
      const folioActions=['owner','manager','receptionist'].includes(role)?`<button class="secondary" data-action="charge" data-id="${s.id}">Add charge</button> <button class="secondary" data-action="folioPay" data-id="${s.id}">Record payment</button> <button class="gold" data-action="checkout" data-id="${s.reservation_id}">Check out</button> <button class="secondary" data-action="retain" data-id="${s.id}">Retain</button> <button class="secondary" data-action="void" data-id="${s.id}">Void charge</button>`:'Read only';
      return `<tr><td>${esc(g.full_name||'Guest')} / Room ${esc(room.room_number||'—')}${new Date(s.expected_check_out)<=new Date()?' <strong class="danger">OVERDUE</strong>':''}</td><td>${esc(s.stay_number||s.id.slice(0,8))}</td><td>${money(ch)}</td><td>${money(pay)}</td><td class="${due>0?'danger':'good'}">${money(due)}</td><td>${folioActions}</td></tr>`;
    }).join('')||'<tr><td colspan="6">No guests currently checked in.</td></tr>';

    $('krFolioHistoryRows').innerHTML=folioPayments.slice(0,100).map(p=>{
      const s=stays.find(x=>x.id===p.stay_id);
      return `<tr><td>${esc(p.receipt_number)}</td><td>${esc(s?.stay_number||s?.id?.slice(0,8)||'—')}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)} ${esc(p.transfer_channel||'')}</td><td>${esc(p.payment_status)}</td><td>${esc(p.received_by||'—')}</td><td>${esc(p.verified_by||'—')}</td><td><button type="button" class="secondary" data-payment-receipt="${esc(p.id)}">Reprint</button></td></tr>`;
    }).join('')||'<tr><td colspan="8">No guest folio payments recorded.</td></tr>';

    const fp=folioPayments.filter(p=>p.payment_status==='pending');
    $('krFolioPendingRows').innerHTML=fp.map(p=>`<tr><td>${esc(p.receipt_number)}</td><td>${money(p.amount)}</td><td>${esc(p.payment_method)} ${esc(p.transfer_channel||'')}</td><td>${esc(p.received_by)}</td><td>${['owner','manager'].includes(role)&&p.received_by!==staffId?`<button class="gold" data-action="verifyFolio" data-id="${p.id}">Verify</button> <button class="secondary" data-action="rejectFolio" data-id="${p.id}">Reject</button>`:'Awaiting another Manager / Owner'}</td></tr>`).join('')||'<tr><td colspan="5">No pending folio payments.</td></tr>';

    const pendingTasks=tasks.filter(t=>t.task_status!=='ready');
    $('krHousekeepingRows').innerHTML=pendingTasks.map(t=>{
      const room=roomMap.get(t.room_id)||{};
      return `<tr><td>${esc(room.room_number||'—')}</td><td>${esc(t.task_status)}</td><td>${esc(t.created_at||'')}</td><td>${['owner','manager'].includes(role)?`<button class="gold" data-action="clear" data-id="${t.id}">Approve ready</button>`:'Awaiting Manager / Owner'}</td></tr>`;
    }).join('')||'<tr><td colspan="4">No rooms awaiting housekeeping clearance.</td></tr>';
    $('krCreateDetails').style.display=['owner','manager','receptionist'].includes(role)?'':'none';
  }

  function reprintFolioPayment(event){
    const button=event.target.closest('button[data-payment-receipt]');
    if(!button)return;
    const payment=folioPayments.find(p=>p.id===button.dataset.paymentReceipt);
    if(!payment)return alert('Payment receipt could not be found. Refresh and try again.');
    const stay=stays.find(s=>s.id===payment.stay_id)||{};
    const reservation=reservations.find(r=>r.id===stay.reservation_id)||{};
    const guest=guests.find(g=>g.id===stay.guest_id)||{};
    const room=rooms.find(r=>r.id===stay.room_id)||{};
    const popup=window.open('','_blank','width=420,height=700');
    if(!popup)return alert('Allow pop-ups for this site to reprint the receipt.');
    const method=[payment.payment_method,payment.transfer_channel].filter(Boolean).join(' — ');
    const paymentDate=payment.created_at?new Date(payment.created_at).toLocaleString('en-NG'):'—';
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${esc(payment.receipt_number||'')}</title><style>
      @page{size:80mm auto;margin:5mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#111;width:72mm;margin:0 auto;padding:8px}
      h1{text-align:center;font-size:18px;margin:0 0 4px}.center{text-align:center}.line{border-top:1px dashed #222;margin:9px 0}
      .row{display:flex;justify-content:space-between;gap:10px;margin:5px 0}.total{font-weight:bold;font-size:15px}
      .copy{font-size:11px;font-weight:bold;letter-spacing:1px;text-align:center;margin:6px 0}
      @media screen{body{margin:18px auto;padding:16px;border:1px solid #ddd;box-shadow:0 3px 18px #0002}}
    </style></head><body><h1>K&C HOTEL</h1><div class="center">GUEST FOLIO PAYMENT RECEIPT</div><div class="copy">REPRINT COPY</div><div class="line"></div>
      <div><b>Receipt:</b> ${esc(payment.receipt_number||'—')}</div><div><b>Date:</b> ${esc(paymentDate)}</div>
      <div><b>Guest:</b> ${esc(guest.full_name||'Guest')}</div><div><b>Room:</b> ${esc(room.room_number||'—')}</div>
      <div><b>Stay:</b> ${esc(stay.stay_number||stay.id?.slice(0,8)||'—')}</div>
      <div><b>Reservation:</b> ${esc(reservation.reservation_code||'—')}</div>
      <div class="line"></div><div class="row total"><span>Amount received</span><span>${money(payment.amount)}</span></div>
      <div><b>Method:</b> ${esc(method||'—')}</div>
      ${payment.transaction_reference?`<div><b>Reference:</b> ${esc(payment.transaction_reference)}</div>`:''}
      <div><b>Status:</b> ${esc(payment.payment_status||'—')}</div>
      <div class="line"></div><div class="center">Thank you.</div><script>window.addEventListener('load',()=>{window.focus();window.print()});</script></body></html>`);
    popup.document.close();
  }

  // Room payment window: opens straight after booking, or from the Payment button.
  function openPayment(id){
    const r=reservations.find(x=>x.id===id);
    if(!r)return alert('Booking saved. Use its Payment button in the register.');
    const recorded=payments.filter(p=>p.reservation_id===id&&['pending','confirmed'].includes(p.payment_status)).reduce((a,p)=>a+Number(p.amount),0);
    const due=Math.max(0,Number(r.total_amount)-recorded);
    if(!due)return alert('The full room amount is already recorded.');
    const box=document.createElement('dialog');
    box.style.cssText='width:min(420px,92vw);border:0;border-radius:18px;padding:22px;box-shadow:0 30px 80px #0008';
    box.innerHTML=`<form class="grid" style="display:grid;gap:12px">
      <h2 style="margin:0">Collect room payment</h2>
      <p style="margin:0">${esc(r.reservation_code)}<br>Amount due: <strong>${money(due)}</strong></p>
      <label>Amount (₦)<input name="amount" type="number" min="1" step="0.01" max="${due}" value="${due}" required style="width:100%"></label>
      <label>Payment mode<select name="method" required style="width:100%"><option value="">Select</option><option value="cash">Cash</option><option value="pos">POS</option><option value="moniepoint">Moniepoint transfer</option><option value="bt">BT transfer</option></select></label>
      <label>Reference (optional)<input name="ref" style="width:100%"></label>
      <button class="gold" type="submit">Record payment</button>
      <button class="secondary" type="button" data-later>Pay later</button></form>`;
    document.body.appendChild(box);
    box.addEventListener('close',()=>box.remove());
    box.querySelector('[data-later]').addEventListener('click',()=>box.close());
    box.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();
      const form=event.target,button=event.submitter||form.querySelector('[type=submit]');
      if(button.disabled)return;
      const method=form.elements.method.value,amount=Number(form.elements.amount.value);
      button.disabled=true;
      try{
        const {error}=await client().rpc('kc_submit_reservation_payment',{p_reservation_id:id,p_amount:amount,p_payment_method:method,
          p_transfer_channel:method==='moniepoint'?'Moniepoint':method==='bt'?'BT':null,p_payment_reference:form.elements.ref.value.trim()||null,p_notes:null});
        if(error)throw error;
      }catch(e){button.disabled=false;return alert(e.message||'Payment was not recorded.');}
      box.close();
      await refresh().catch(showError);
      if(amount<due-0.009)return alert('Payment was confirmed. The remaining accommodation balance must be paid before check-in.');
      if(r.check_in_date>localDate(new Date()))return alert('Paid in full. Check in on the arrival date.');
      if(!confirm('Paid in full. Check in the guest now?'))return;
      const {error}=await client().rpc('kc_check_in_reservation',{p_reservation_id:id});
      if(error)return alert(error.message);
      await refresh().catch(showError);alert('Guest checked in.');
    });
    box.showModal();
  }

  async function reservationAction(event){
    const b=event.target.closest('button[data-action]');if(!b||busy)return;
    const {action,id}=b.dataset;
    try{
      if(action==='cancel'){
        const reason=prompt('Reason for cancelling this booking:');if(!reason)return;
        const {error}=await client().rpc('kc_cancel_reservation',{p_reservation_id:id,p_reason:reason});
        if(error)throw error;await refresh();return alert('Booking cancelled.');
      }
      if(action==='pay'){
        openPayment(id);
      }else if(action==='checkin'){
        if(!confirm('Check in this guest? The system will require 100% confirmed accommodation payment and a vacant, ready room.'))return;
        setBusy(true);const {error}=await client().rpc('kc_check_in_reservation',{p_reservation_id:id});if(error)throw error;await refresh();alert('Guest checked in.');
      }
    }catch(e){alert(e.message||'Action failed.');}
    finally{setBusy(false);}
  }

  setInterval(()=>{if(!document.hidden&&!busy&&$('reservationEnginePanel'))refresh().catch(showError);},60000);

  async function folioAction(event){
    const b=event.target.closest('button[data-action]');if(!b||busy)return;
    const {action,id}=b.dataset;
    try{
      if(action==='void'){
        const {data,error}=await client().from('guest_folio_charges').select('id,description,total_amount').eq('stay_id',id).eq('charge_status','active');
        if(error)throw error;
        if(!data.length)return alert('No active charges.');
        const n=prompt(data.map((c,i)=>(i+1)+'. '+c.description+' ₦'+c.total_amount).join('\n')+'\n\nNumber to void:');if(!n)return;
        const charge=data[Number(n)-1];if(!charge)return alert('Invalid number.');
        const reason=prompt('Reason:');if(!reason)return;
        const res=await client().rpc('kc_void_folio_charge',{p_charge_id:charge.id,p_reason:reason});
        if(res.error)throw res.error;await refresh();return alert('Charge voided.');
      }
      if(action==='retain'){
        const stay=stays.find(x=>x.id===id);if(!stay)return;
        const date=prompt('New check-out date (YYYY-MM-DD). Keep the current date only to record an unpaid room balance.','');
        if(!date)return;
        const mode=prompt('Payment mode for any amount due: cash, pos, transfer or moniepoint');
        if(mode===null)return;
        const method=mode.trim().toLowerCase()==='moniepoint'?'money_point_transfer':mode.trim().toLowerCase();
        const channel=method==='money_point_transfer'?'Moniepoint':method==='transfer'?'BT':null;
        const reference=method==='cash'?null:prompt('Payment reference (optional):','');
        if(!confirm('Retain this guest until '+date+' at 12:00 noon? Only continue if the payment has been received.'))return;
        setBusy(true);
        try{
          const {data,error}=await client().rpc('kc_retain_stay',{p_reservation_id:stay.reservation_id,p_new_checkout:date.trim(),p_payment_method:method||null,p_transfer_channel:channel,p_reference:reference});
          if(error)throw error;await refresh();alert('Stay retained. Amount recorded: ₦'+Number(data).toLocaleString());
        }finally{setBusy(false);}
        return;
      }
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
    const row=$('krReservationRows');if(row)row.innerHTML='<tr><td colspan="11">Could not load cloud reservations: '+esc(e.message)+' . Confirm migration 004 is applied after review.</td></tr>';
  }

  window.addEventListener('kc:staff-ready',async e=>{
    mount();role=e.detail?.profile?.role||'';staffId=e.detail?.profile?.id||null;authId=e.detail?.userId||null;
    try{await refresh();}catch(err){showError(err);}
  });
  window.addEventListener('kc:staff-logout',()=>{
    role='';staffId=null;authId=null;
    if($('krReservationRows'))$('krReservationRows').innerHTML='<tr><td colspan="11">Sign in to load reservations.</td></tr>';
    if($('krFolioRows'))$('krFolioRows').innerHTML='<tr><td colspan="6">Sign in to load guest folios.</td></tr>';
  });
})();

