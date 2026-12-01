/* ============================================================================
 * ElecSim — inline SVG icon library (no emoji anywhere).
 * Usage: I('bolt') -> '<svg ...>...</svg>'. Stroke-based, inherits currentColor.
 * ==========================================================================*/
(function () {
  'use strict';
  var P = {
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M10 20v-5h4v5"/>',
    book: '<path d="M5 4.5h11a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2z"/><path d="M5 17.5A2 2 0 0 1 7 15.5h11"/><path d="M9 8h6"/>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>',
    play: '<path fill="currentColor" stroke="none" d="M8 5.5v13l11-6.5z"/>',
    check: '<path d="M4.5 12.5 10 18 19.5 6.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    chevL: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    chevR: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
    arrowR: '<path d="M4 12h15"/><path d="M13.5 6 19.5 12l-6 6"/>',
    lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 5.5H4.5a2.5 2.5 0 0 0 2.6 3M17 5.5h2.5a2.5 2.5 0 0 1-2.6 3"/><path d="M12 14v3M8.5 20h7M10 17h4"/>',
    medal: '<circle cx="12" cy="14.5" r="5"/><path d="M8.5 10 6 3.5h4L12 8l2-4.5h4L15.5 10"/><path d="M12 12.2l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 14.3l2-.3z"/>',
    print: '<path d="M7 8V3.5h10V8"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 13.5h10V21H7z"/>',
    bulb: '<path d="M9.5 18h5"/><path d="M10.5 21h3"/><path d="M12 3.5a6 6 0 0 1 3.5 10.8c-.8.6-1 1.4-1 2.2h-5c0-.8-.2-1.6-1-2.2A6 6 0 0 1 12 3.5z"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 3.5V8h-4.5"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.7l5.9-.8z"/>',
    starFill: '<path fill="currentColor" stroke="none" d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.7l5.9-.8z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M4.5 6.5h15"/><path d="M9 6V4.5h6V6"/><path d="M6.5 6.5 7.5 20h9l1-13.5"/><path d="M10 10v6M14 10v6"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    flame: '<path d="M12 3.5s5.5 5 5.5 9.5a5.5 5.5 0 0 1-11 0c0-2 1-3.8 2-5.2.3 1.4 1 2.2 2 2.6-.3-2.4.4-5 1.5-6.9z"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
    sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.2A2.6 2.6 0 0 1 12 7.5c1.5 0 2.6 1 2.6 2.4 0 1.9-2.6 2.2-2.6 4.1"/><path d="M12 17h.01" stroke-width="2.4"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><path d="M12 7.5h.01" stroke-width="2.4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/>',
    award: '<circle cx="12" cy="9" r="5.5"/><path d="M8.8 13.5 7 21l5-2.6L17 21l-1.8-7.5"/>',
    zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>',
    battery: '<rect x="3" y="8" width="15" height="9" rx="2"/><path d="M21 11v3"/><path d="M9 9.5v5M12 8.5v7"/>',
    wave: '<path d="M2 12c2 0 2-5 4-5s2 10 4 10 2-10 4-10 2 5 4 5"/>',
    gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18 16 9"/><circle cx="12" cy="18" r="1.4" fill="currentColor" stroke="none"/>',
    toggle: '<rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="17" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
    capacitor: '<path d="M7 4v16M17 4v16"/><path d="M7 9h10M7 15h10"/>',
    inductor: '<path d="M3 16h2a3 3 0 0 0 6 0h2a3 3 0 0 0 6 0h2"/><path d="M3 16V8M21 16V8"/>',
    diode: '<path d="M4 7h7l7 5-7 5H4z"/><path d="M18 7v10"/>',
    led: '<path d="M4 7h7l7 5-7 5H4z"/><path d="M18 7v10"/><path d="M21 5l1.5-1.5M22 9.5 23.5 9M22 14.5 23.5 15"/>',
    wire: '<path d="M3 12h18"/>',
    ground: '<path d="M12 3v9M8 12h8M9.5 15h5M11 18h2"/>',
    voltmeter: '<circle cx="12" cy="12" r="8"/><path d="M9 15l3-5 3 3"/>',
    ammeter: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
    scope: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M5 14c2 0 2-5 4-5s2 8 4 8 2-8 4-8"/>',
    rotate: '<path d="M4 12a8 8 0 1 1 2.3 5.6"/><path d="M4 12V7M4 12h5"/>',
    grid: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 10h16M4 15h16M10 4v16M15 4v16"/>',
    settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
    certificate: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="11" r="3.5"/><path d="M9 15h6M8 18h8"/>',
    rocket: '<path d="M12 3.5c3.5 1.5 5.5 5 5.5 9l-2.5 2.5h-6L6.5 12.5c0-4 2-7.5 5.5-9z"/><circle cx="12" cy="10" r="1.8"/><path d="M9 15.5 7 20l3-1.5M15 15.5 17 20l-3-1.5M12 17v3"/>',
    slider: '<path d="M5 8h9M16 8h3M5 16h3M12 16h7"/><circle cx="14" cy="8" r="2.2"/><circle cx="10" cy="16" r="2.2"/>',
    layers: '<path d="M12 4 3 9l9 5 9-5z"/><path d="M3 14l9 5 9-5"/>',
    flag: '<path d="M6 21V4M6 4h12l-2 4 2 4H6"/>',
    play2: '<path fill="currentColor" stroke="none" d="M8 5.5v13l11-6.5z"/>',
    pin: '<path d="M12 21s7-6.3 7-11a7 7 0 0 0-14 0c0 4.7 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>',
    thermometer: '<path d="M14 14V5a2 2 0 0 0-4 0v9a4 4 0 1 0 4 0z"/>',
    shield: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/>',
    breaker: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v4M15 3v4M9 17v4M15 17v4"/><rect x="8" y="10" width="8" height="4" rx="1"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 15.5 16 11 7 20"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
    current: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    wrench: '<path d="M14.7 6.3a4.5 4.5 0 0 0-5.9 5.9L4 17l3 3 4.8-4.8a4.5 4.5 0 0 0 5.9-5.9l-2.6 2.6-2-2z"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><rect x="8" y="6" width="8" height="3.5" rx=".8"/><path d="M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 17h.01M12 17h.01M15.5 17h.01" stroke-width="2.4"/>',
    probe: '<path d="M7 3v6l-2 3v3h4v-3L7 9"/><path d="M7 15v6"/><path d="M17 3v6l-2 3v3h4v-3l-2-3"/><path d="M17 15v6"/>',
    volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>',
    mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 9v5"/><path d="M12 17h.01" stroke-width="2.4"/>'
  };
  function I(name, cls) {
    var body = P[name] || P.help;
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true">' + body + '</svg>';
  }
  if (typeof window !== 'undefined') { window.ELEC_ICONS = P; window.I = I; }
})();
