// Front-desk shortcuts shown across the dashboard and payment pages.
(function () {
  let bar;

  function metric(id, value) {
    const target = document.getElementById(id);
    if (target) target.textContent = String(value ?? 0);
  }

  function refresh() {
    if (!bar) return;
    metric("kcQuickOccupied", document.getElementById("roomOccupied")?.textContent);
    metric("kcQuickAvailable", document.getElementById("roomAvailable")?.textContent);

    let shiftEntries = 0;
    let billsOwing = 0;
    try {
      const records = typeof getRecords === "function" ? getRecords() : [];
      const shiftId = typeof activeShift !== "undefined" ? activeShift?.id : null;
      shiftEntries = shiftId ? records.filter(record => record.shiftId === shiftId).length : 0;
      if (typeof outstandingFor === "function") {
        billsOwing = records.filter(record =>
          !record.settlementOf && !String(record.receipt || "").startsWith("SET-") &&
          outstandingFor(record) > 0.009
        ).length;
      }
    } catch (error) {
      console.warn("Could not refresh front-desk shortcuts:", error);
    }
    metric("kcQuickShiftEntries", shiftEntries);
    metric("kcQuickBillsOwing", billsOwing);
  }

  function mount() {
    if (bar || !document.querySelector("#mainApp .kc-workspace")) return;
    bar = document.createElement("aside");
    bar.className = "kc-quickbar";
    bar.hidden = true;
    bar.setAttribute("aria-label", "Front desk quick actions");
    bar.innerHTML = `
      <div class="kc-quick-metric"><span>Occupied</span><strong id="kcQuickOccupied">0</strong></div>
      <div class="kc-quick-metric"><span>Available</span><strong id="kcQuickAvailable">0</strong></div>
      <div class="kc-quick-metric"><span>Shift entries</span><strong id="kcQuickShiftEntries">0</strong></div>
      <div class="kc-quick-metric"><span>Bills owing</span><strong id="kcQuickBillsOwing">0</strong></div>
      <button type="button" class="kc-quick-action" data-kc-quick="booking">New booking</button>
      <button type="button" class="kc-quick-action" data-kc-quick="payment">Take payment</button>`;
    document.body.appendChild(bar);
    bar.addEventListener("click", event => {
      const button = event.target.closest("button[data-kc-quick]");
      if (!button || button.disabled) return;
      const destination = button.dataset.kcQuick === "booking" ? "reservations" : "payments";
      document.querySelector(`.kc-nav-button[data-page="${destination}"]`)?.click();
      window.setTimeout(() => {
        if (destination === "booking") {
          const form = document.getElementById("krCreateDetails");
          if (form) form.open = true;
          (form || document.getElementById("reservationEnginePanel"))?.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
          document.getElementById("paymentForm")?.scrollIntoView({ behavior: "smooth", block: "start" });
          document.getElementById("guest")?.focus({ preventScroll: true });
        }
      }, 80);
    });
    refresh();
  }

  function applyPermissions(event) {
    if (!bar) return;
    const role = event.detail?.role;
    const canOperate = ["owner", "manager", "receptionist"].includes(role);
    const canBook = canOperate && !!document.querySelector('.kc-nav-button[data-page="reservations"]');
    const canPay = canOperate && !!document.querySelector('.kc-nav-button[data-page="payments"]');
    bar.querySelector('[data-kc-quick="booking"]').hidden = !canBook;
    bar.querySelector('[data-kc-quick="payment"]').hidden = !canPay;
  }

  window.addEventListener("kc:dashboard-ready", mount);
  window.addEventListener("kc:permissions-applied", applyPermissions);
  window.addEventListener("kc:staff-ready", () => { if (bar) { bar.hidden = false; refresh(); } });
  window.addEventListener("kc:staff-logout", () => { if (bar) bar.hidden = true; });
  window.addEventListener("kc:dashboard-room-select", refresh);
  window.addEventListener("storage", refresh);
  window.setInterval(refresh, 5000);
  if (document.readyState !== "loading") mount();
})();
