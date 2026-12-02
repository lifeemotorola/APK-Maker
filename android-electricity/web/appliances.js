/* ============================================================================
 * ElecSim - Appliance library: 140+ real household electrical appliances.
 *
 *  1. Course  : an appliance guide (ratings, how it works, the circuit it
 *               needs, energy cost, safety) with a quiz for every appliance.
 *  2. Hands-on: a Load Bench where you plug appliances into real branch
 *               circuits (breaker + wire gauge + run length) solved with the
 *               MNA engine: breakers trip, long thin wires drop voltage,
 *               motors draw reactive current. Workshop outlets accept them too.
 *  3. Practice: 200+ generated challenges - size the circuit for every
 *               appliance, split loads across two circuits, predict a trip.
 *
 * Each appliance is modelled as an impedance at its rated voltage:
 *   |Z| = V^2 * pf / P,  R = |Z| pf,  X = |Z| sin(acos pf)  (series R-L).
 * No emoji or glyph symbols anywhere (build check).
 * ==========================================================================*/
(function (root, factory) {
  var eng = (root && root.ElecEngine) || null;
  if (!eng && typeof require === 'function') { try { eng = require('./engine.js'); } catch (e) { eng = null; } }
  var api = factory(eng);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ElecAppliances = api;
})(this, function (Engine) {
  'use strict';

  var FREQ = 60;
  var IMG = {
    microwave: '/img/appl/microwave.jpg', fridge: '/img/appl/fridge.jpg', washer: '/img/appl/washer.jpg',
    aircon: '/img/appl/aircon.jpg', heater: '/img/appl/heater.jpg', tv: '/img/appl/tv.jpg',
    laptop: '/img/appl/laptop.jpg', kettle: '/img/appl/kettle.jpg', hairdryer: '/img/appl/hairdryer.jpg',
    drill: '/img/appl/drill.jpg', lamp: '/img/parts/lamp.jpg', lampOn: '/img/parts/lamp_on.jpg',
    fan: '/img/parts/fan.jpg', outlet: '/img/parts/outlet.jpg'
  };

  var CATS = [
    { id: 'kitchen', name: 'Kitchen countertop', img: 'kettle' },
    { id: 'cooking', name: 'Cooking and dishwashing', img: 'microwave' },
    { id: 'cold', name: 'Refrigeration', img: 'fridge' },
    { id: 'laundry', name: 'Laundry', img: 'washer' },
    { id: 'cool', name: 'Cooling and air', img: 'aircon' },
    { id: 'heat', name: 'Heating and hot water', img: 'heater' },
    { id: 'media', name: 'TV and entertainment', img: 'tv' },
    { id: 'office', name: 'Computers and office', img: 'laptop' },
    { id: 'light', name: 'Lighting', img: 'lamp' },
    { id: 'care', name: 'Personal care and health', img: 'hairdryer' },
    { id: 'clean', name: 'Cleaning and home', img: 'drill' },
    { id: 'tools', name: 'Power tools and workshop', img: 'drill' },
    { id: 'outdoor', name: 'Outdoor, garage and EV', img: 'drill' }
  ];

  // Load types: power factor, start-up surge multiple, and how they behave.
  var KINDS = {
    r: { name: 'Resistive heating', pf: 1.0, surge: 1.0, how: 'A resistance element turns all of its current into heat (P = V x I). Power factor is 1, so amps = watts / volts exactly.' },
    h: { name: 'Heater with motor', pf: 0.98, surge: 1.3, how: 'Mostly a resistance heater plus a small fan or drum motor, so it behaves almost like a pure resistance.' },
    m: { name: 'Universal / induction motor', pf: 0.8, surge: 3.0, how: 'A motor draws magnetising (reactive) current on top of its working current, so power factor is about 0.8 and it pulls about 3 times its running current for a moment when it starts.' },
    c: { name: 'Compressor motor', pf: 0.85, surge: 5.0, how: 'A compressor motor pumps refrigerant. It cycles on and off and draws a big locked-rotor surge of about 5 times running current every time it starts.' },
    e: { name: 'Electronic power supply', pf: 0.92, surge: 1.5, how: 'A switch-mode power supply converts AC to low-voltage DC. It draws short current pulses, giving a power factor around 0.9.' },
    l: { name: 'LED / fluorescent lighting', pf: 0.9, surge: 1.0, how: 'A driver or ballast feeds the light source, using a fraction of the power of an incandescent bulb for the same light.' },
    p: { name: 'Power-factor-corrected electronics', pf: 0.99, surge: 1.0, how: 'Electronics with active power factor correction draw a smooth sine-wave current, so they look almost like a pure resistance to the supply.' },
    i: { name: 'Induction / microwave', pf: 0.95, surge: 1.5, how: 'High-frequency electronics create a magnetic field (induction) or microwaves (magnetron) that heat the food directly.' }
  };

  // Flags: d dedicated circuit, g GFCI protection, w hardwired, c continuous load, k kitchen 20 A small-appliance circuit, n needs neutral (120/240 V)
  // [id, name, cat, watts, volts, kind, hours per day (average run time), flags, img, note]
  var RAW = [
    ['kettle', 'Electric kettle', 'kitchen', 1500, 120, 'r', 0.2, 'k', 'kettle', 'Boils 1 litre in about 3 minutes, one of the biggest plug-in loads in a kitchen.'],
    ['toaster', 'Toaster', 'kitchen', 1100, 120, 'r', 0.1, 'k', 'kettle', 'Nichrome wires glow red hot to brown the bread.'],
    ['toasteroven', 'Toaster oven', 'kitchen', 1500, 120, 'r', 0.3, 'k', 'microwave', 'A small oven with top and bottom elements.'],
    ['microwave', 'Microwave oven', 'kitchen', 1200, 120, 'i', 0.25, 'k', 'microwave', 'A magnetron makes 2.45 GHz microwaves that heat the water in food. Input power is higher than the cooking power printed on the door.'],
    ['coffee', 'Drip coffee maker', 'kitchen', 1000, 120, 'r', 0.3, 'k', 'kettle', 'A heating element boils water up a tube and keeps the pot warm.'],
    ['espresso', 'Espresso machine', 'kitchen', 1350, 120, 'h', 0.3, 'k', 'kettle', 'A boiler plus a vibration pump pushes hot water through coffee at high pressure.'],
    ['blender', 'Blender', 'kitchen', 600, 120, 'm', 0.05, 'k', 'kettle', 'A high-speed universal motor spins the blades.'],
    ['foodproc', 'Food processor', 'kitchen', 700, 120, 'm', 0.05, 'k', 'kettle', 'An induction or universal motor drives slicing and chopping discs.'],
    ['mixer', 'Stand mixer', 'kitchen', 325, 120, 'm', 0.1, 'k', 'kettle', 'A geared motor turns the beater for dough and batter.'],
    ['airfryer', 'Air fryer', 'kitchen', 1700, 120, 'h', 0.3, 'k', 'microwave', 'A heating element and a fan blow very hot air around the food.'],
    ['ricecooker', 'Rice cooker', 'kitchen', 700, 120, 'r', 0.5, 'k', 'kettle', 'A plate heater cooks until the water is gone, then a thermostat switches to warm.'],
    ['slowcooker', 'Slow cooker', 'kitchen', 250, 120, 'r', 6, 'kc', 'kettle', 'Low power for many hours: a continuous load.'],
    ['pressurecooker', 'Electric pressure cooker', 'kitchen', 1000, 120, 'r', 0.5, 'k', 'kettle', 'A sealed pot with a heater and pressure sensor cooks fast.'],
    ['waffle', 'Waffle iron', 'kitchen', 1000, 120, 'r', 0.1, 'k', 'kettle', 'Two heated plates cook batter.'],
    ['grill', 'Countertop electric grill', 'kitchen', 1500, 120, 'r', 0.2, 'k', 'microwave', 'Heated grill plates, often both sides.'],
    ['skillet', 'Electric skillet', 'kitchen', 1500, 120, 'r', 0.3, 'k', 'kettle', 'A frying pan with a built-in element and thermostat.'],
    ['juicer', 'Juicer', 'kitchen', 400, 120, 'm', 0.05, 'k', 'kettle', 'A motor spins a shredding basket or slow auger.'],
    ['breadmaker', 'Bread maker', 'kitchen', 600, 120, 'h', 0.5, 'k', 'microwave', 'Kneads with a motor, then bakes with an element.'],
    ['hotplate', 'Hot plate (single burner)', 'kitchen', 1500, 120, 'r', 0.4, 'k', 'kettle', 'A coil or cast-iron plate heater.'],
    ['inductionplate', 'Induction hot plate', 'kitchen', 1800, 120, 'i', 0.5, 'k', 'kettle', 'Uses the full 15 A of a plug: give it its own circuit if you can.'],
    ['sandwich', 'Sandwich maker', 'kitchen', 750, 120, 'r', 0.1, 'k', 'kettle', 'Two small heated plates.'],
    ['canopener', 'Electric can opener', 'kitchen', 150, 120, 'm', 0.01, 'k', 'kettle', 'A small geared motor.'],
    ['dehydrator', 'Food dehydrator', 'kitchen', 600, 120, 'h', 8, 'kc', 'heater', 'Warm air for hours: a continuous load.'],
    ['icemaker', 'Countertop ice maker', 'kitchen', 150, 120, 'c', 4, 'k', 'fridge', 'A small compressor freezes water on cold fingers.'],
    ['waterdisp', 'Water dispenser (hot and cold)', 'kitchen', 550, 120, 'r', 2, '', 'fridge', 'A hot tank element plus a small cooling compressor.'],
    ['range', 'Electric range (cooktop + oven)', 'cooking', 12000, 240, 'r', 1, 'dn', 'microwave', 'Needs 120/240 V: 240 V for the elements, 120 V for the clock and light.'],
    ['walloven', 'Electric wall oven', 'cooking', 4000, 240, 'r', 1, 'dw', 'microwave', 'Bake and broil elements at 240 V.'],
    ['cooktop', 'Electric cooktop', 'cooking', 7000, 240, 'r', 1, 'dw', 'microwave', 'Four radiant elements at 240 V.'],
    ['indcooktop', 'Induction cooktop', 'cooking', 7200, 240, 'i', 1, 'dw', 'microwave', 'Induction coils heat iron pans directly.'],
    ['dishwasher', 'Dishwasher', 'cooking', 1800, 120, 'h', 1, 'dg', 'washer', 'Water heater element, wash pump and dry fan. Dedicated circuit and GFCI.'],
    ['disposal', 'Garbage disposal', 'cooking', 600, 120, 'm', 0.05, 'dg', 'drill', 'A 1/2 HP motor grinds food waste.'],
    ['rangehood', 'Range hood', 'cooking', 200, 120, 'm', 1, '', 'fan', 'Fan and lights over the stove.'],
    ['warmingdrawer', 'Warming drawer', 'cooking', 450, 120, 'r', 1, '', 'microwave', 'Keeps food warm with a low-power element.'],
    ['fridge', 'Refrigerator', 'cold', 200, 120, 'c', 8, 'd', 'fridge', 'The compressor runs about a third of the day. Its own circuit stops other loads tripping it.'],
    ['minifridge', 'Mini fridge', 'cold', 85, 120, 'c', 8, '', 'fridge', 'A small compressor fridge.'],
    ['freezer', 'Chest freezer', 'cold', 100, 120, 'c', 8, 'd', 'fridge', 'Very efficient: cold air stays in when you open the lid.'],
    ['uprightfreezer', 'Upright freezer', 'cold', 150, 120, 'c', 9, 'd', 'fridge', 'Frost-free models add a defrost heater.'],
    ['winecooler', 'Wine cooler', 'cold', 90, 120, 'c', 10, '', 'fridge', 'Holds about 12 degrees C.'],
    ['beveragecooler', 'Beverage display cooler', 'cold', 300, 120, 'c', 12, 'd', 'fridge', 'Glass-door shop cooler, runs most of the day.'],
    ['washer', 'Washing machine', 'laundry', 500, 120, 'm', 1, 'dg', 'washer', 'Drum motor and pump. Laundry circuit: 20 A and GFCI.'],
    ['dryer', 'Electric clothes dryer', 'laundry', 5600, 240, 'h', 1, 'dn', 'washer', 'A 240 V heating element plus a 120 V drum motor: needs a 4-wire 30 A circuit.'],
    ['gasdryer', 'Gas dryer (motor and controls)', 'laundry', 700, 120, 'm', 1, 'd', 'washer', 'Gas makes the heat; electricity runs the drum and igniter.'],
    ['iron', 'Clothes iron', 'laundry', 1200, 120, 'r', 0.3, '', 'kettle', 'A thermostat cycles the soleplate element.'],
    ['steamer', 'Garment steamer', 'laundry', 1500, 120, 'r', 0.2, '', 'kettle', 'Boils water into steam.'],
    ['sewing', 'Sewing machine', 'laundry', 100, 120, 'm', 0.5, '', 'drill', 'A small motor with a foot speed control.'],
    ['windowac', 'Window AC (8,000 BTU)', 'cool', 750, 120, 'c', 8, 'c', 'aircon', 'Compressor and two fans in one box.'],
    ['windowac2', 'Window AC (12,000 BTU)', 'cool', 1100, 120, 'c', 8, 'cd', 'aircon', 'Large window units deserve their own circuit.'],
    ['portableac', 'Portable AC', 'cool', 1200, 120, 'c', 8, 'cd', 'aircon', 'Rolls on the floor and vents hot air out a window hose.'],
    ['splitac', 'Split AC 1.5 ton (18,000 BTU)', 'cool', 1800, 240, 'c', 8, 'cdw', 'aircon', 'Indoor fan unit plus outdoor compressor at 240 V.'],
    ['splitac1', 'Split AC 1 ton (12,000 BTU)', 'cool', 1100, 240, 'c', 8, 'cdw', 'aircon', 'Inverter models ramp the compressor gently with little surge.'],
    ['centralac', 'Central AC 3 ton', 'cool', 3500, 240, 'c', 8, 'cdw', 'aircon', 'Outdoor condenser on its own 240 V circuit with a disconnect.'],
    ['ceilingfan', 'Ceiling fan', 'cool', 60, 120, 'm', 8, 'c', 'fan', 'A slow, quiet induction motor.'],
    ['boxfan', 'Box fan', 'cool', 75, 120, 'm', 8, 'c', 'fan', 'Three-speed shaded-pole motor.'],
    ['standfan', 'Pedestal fan', 'cool', 50, 120, 'm', 8, 'c', 'fan', 'Oscillating fan.'],
    ['towerfan', 'Tower fan', 'cool', 60, 120, 'm', 8, 'c', 'fan', 'Tall cross-flow blower.'],
    ['dehumid', 'Dehumidifier', 'cool', 300, 120, 'c', 12, 'c', 'aircon', 'A compressor condenses water out of the air.'],
    ['evapcooler', 'Evaporative cooler', 'cool', 200, 120, 'm', 8, 'c', 'fan', 'A fan blows air through wet pads.'],
    ['exhaustfan', 'Bathroom exhaust fan', 'cool', 30, 120, 'm', 1, '', 'fan', 'Removes moisture from bathrooms.'],
    ['atticfan', 'Attic fan', 'cool', 300, 120, 'm', 4, 'w', 'fan', 'Pushes hot air out of the roof space.'],
    ['spaceheater', 'Space heater', 'heat', 1500, 120, 'h', 4, 'c', 'heater', 'Draws 12.5 A: plug it straight into the wall, never into an extension cord.'],
    ['oilheater', 'Oil-filled radiator', 'heat', 1500, 120, 'r', 6, 'c', 'heater', 'Heats sealed oil that radiates gently.'],
    ['baseboard', 'Baseboard heater (6 ft)', 'heat', 1500, 240, 'r', 6, 'cw', 'heater', 'Hardwired 240 V convection heater with a wall thermostat.'],
    ['wallheater', 'Wall heater', 'heat', 2000, 240, 'h', 4, 'cw', 'heater', 'Fan-forced heater in the wall.'],
    ['heatpump', 'Heat pump 3 ton', 'heat', 3600, 240, 'c', 8, 'cdw', 'aircon', 'Moves heat instead of making it: 2 to 4 times more efficient than resistance heat.'],
    ['furnace', 'Electric furnace (15 kW)', 'heat', 15000, 240, 'r', 4, 'cdw', 'heater', 'Large resistance elements in the air handler.'],
    ['furnacefan', 'Gas furnace blower', 'heat', 500, 120, 'm', 6, 'cd', 'fan', 'Blower motor and controls of a gas furnace.'],
    ['waterheater', 'Tank water heater (4.5 kW)', 'heat', 4500, 240, 'r', 3, 'cdw', 'heater', 'Two elements take turns heating a 50 gallon tank.'],
    ['tankless', 'Tankless water heater (18 kW)', 'heat', 18000, 240, 'r', 1, 'dw', 'heater', 'Heats water instantly as it flows: a huge load.'],
    ['pouheater', 'Point-of-use water heater', 'heat', 1500, 120, 'r', 1, 'dw', 'heater', 'A small tank under a sink.'],
    ['instantshower', 'Instant electric shower', 'heat', 5500, 240, 'r', 0.3, 'dgw', 'heater', 'Heats water at the shower head: needs its own 240 V circuit with GFCI.'],
    ['blanket', 'Electric blanket', 'heat', 100, 120, 'r', 8, 'c', 'heater', 'Fine heating wires sewn into a blanket.'],
    ['floorheat', 'Radiant floor heat mat', 'heat', 600, 120, 'r', 4, 'cgw', 'heater', 'Heating cable under tile, GFCI protected.'],
    ['heatlamp', 'Heat lamp', 'heat', 250, 120, 'r', 1, '', 'lamp', 'Infrared bulb for warmth.'],
    ['towelwarmer', 'Towel warmer', 'heat', 100, 120, 'r', 6, 'cg', 'heater', 'Heated rail in a bathroom.'],
    ['tv32', 'LED TV 32 inch', 'media', 45, 120, 'e', 5, '', 'tv', 'LED backlight and electronics.'],
    ['tv55', 'LED TV 55 inch', 'media', 100, 120, 'e', 5, '', 'tv', 'Brighter backlight, more watts.'],
    ['tv75', 'LED TV 75 inch', 'media', 200, 120, 'e', 5, '', 'tv', 'Big screens use more power.'],
    ['soundbar', 'Soundbar', 'media', 30, 120, 'e', 4, '', 'tv', 'Class-D amplifier and speakers.'],
    ['avreceiver', 'AV receiver', 'media', 300, 120, 'e', 3, '', 'tv', 'Multi-channel amplifier.'],
    ['console', 'Game console', 'media', 150, 120, 'e', 3, '', 'tv', 'GPU and CPU under load.'],
    ['streaming', 'Streaming stick', 'media', 5, 120, 'e', 5, '', 'tv', 'Tiny but always ready.'],
    ['projector', 'Home projector', 'media', 300, 120, 'e', 3, '', 'tv', 'Lamp or laser light engine.'],
    ['subwoofer', 'Powered subwoofer', 'media', 200, 120, 'e', 3, '', 'tv', 'Built-in amplifier.'],
    ['radio', 'Radio', 'media', 10, 120, 'e', 4, '', 'tv', 'Small electronics.'],
    ['satbox', 'Satellite / cable box', 'media', 25, 120, 'e', 24, 'c', 'tv', 'Draws power 24 hours a day.'],
    ['dvd', 'DVD / Blu-ray player', 'media', 15, 120, 'e', 1, '', 'tv', 'Laser disc drive and decoder.'],
    ['laptop', 'Laptop', 'office', 65, 120, 'e', 8, '', 'laptop', 'The adapter brick converts 120 V AC to about 20 V DC.'],
    ['desktop', 'Desktop computer', 'office', 250, 120, 'p', 8, '', 'laptop', 'Power supply rated higher than its average draw.'],
    ['gamingpc', 'Gaming PC', 'office', 600, 120, 'p', 4, '', 'laptop', 'A big graphics card can draw hundreds of watts.'],
    ['monitor', 'Computer monitor', 'office', 30, 120, 'e', 8, '', 'tv', 'LED-backlit LCD.'],
    ['laserprinter', 'Laser printer', 'office', 600, 120, 'r', 0.2, '', 'laptop', 'A fuser roller heats to melt toner onto paper.'],
    ['inkjet', 'Inkjet printer', 'office', 30, 120, 'e', 0.2, '', 'laptop', 'Low power print head.'],
    ['router', 'Wi-Fi router', 'office', 10, 120, 'e', 24, 'c', 'laptop', 'Always on.'],
    ['modem', 'Internet modem', 'office', 8, 120, 'e', 24, 'c', 'laptop', 'Always on.'],
    ['phonecharger', 'Phone charger', 'office', 10, 120, 'e', 2, '', 'laptop', 'USB power adapter.'],
    ['tabletcharger', 'Tablet charger', 'office', 15, 120, 'e', 2, '', 'laptop', 'USB-C power adapter.'],
    ['ups', 'UPS battery backup', 'office', 100, 120, 'e', 24, 'c', 'laptop', 'Charges a battery and keeps the computer running in a blackout.'],
    ['shredder', 'Paper shredder', 'office', 300, 120, 'm', 0.05, '', 'drill', 'Geared motor with cutters.'],
    ['nas', 'Network storage (NAS)', 'office', 40, 120, 'e', 24, 'c', 'laptop', 'Hard drives spinning all day.'],
    ['led', 'LED bulb (9 W)', 'light', 9, 120, 'l', 6, '', 'lamp', 'Same light as a 60 W incandescent bulb.'],
    ['cfl', 'CFL bulb (14 W)', 'light', 14, 120, 'l', 6, '', 'lamp', 'Compact fluorescent, contains a little mercury.'],
    ['incandescent', 'Incandescent bulb (100 W)', 'light', 100, 120, 'r', 6, '', 'lamp', 'A glowing tungsten filament: 90 percent of the power becomes heat.'],
    ['halogen', 'Halogen floodlight (300 W)', 'light', 300, 120, 'r', 4, '', 'lamp', 'Very hot quartz bulb.'],
    ['fluorescent', 'Fluorescent fixture (2 x 32 W)', 'light', 64, 120, 'l', 8, '', 'lamp', 'Ballast drives two tubes.'],
    ['ledtube', 'LED tube fixture (2 x 18 W)', 'light', 36, 120, 'l', 8, '', 'lamp', 'Replaces fluorescent tubes at half the power.'],
    ['ledflood', 'LED floodlight (50 W)', 'light', 50, 120, 'l', 10, 'g', 'lamp', 'Outdoor security light.'],
    ['holidayled', 'Holiday lights (LED string)', 'light', 30, 120, 'l', 6, 'g', 'lamp', 'Hundreds of LEDs on one cord.'],
    ['holidayinc', 'Holiday lights (incandescent)', 'light', 40, 120, 'r', 6, 'g', 'lamp', 'Mini bulbs wired in series.'],
    ['desklamp', 'LED desk lamp', 'light', 10, 120, 'l', 6, '', 'lamp', 'Low-voltage LED with a driver.'],
    ['aquarium', 'Aquarium (pump, heater, light)', 'light', 150, 120, 'r', 24, 'cg', 'lamp', 'Water and electricity: plug into a GFCI outlet.'],
    ['solarlightcharger', 'Solar lantern charger', 'light', 5, 120, 'e', 3, '', 'lamp', 'Tops up a lantern battery from the mains.'],
    ['hairdryer', 'Hair dryer', 'care', 1875, 120, 'h', 0.2, 'g', 'hairdryer', 'Almost 16 A: bathroom outlets are 20 A GFCI for this reason.'],
    ['flatiron', 'Flat iron', 'care', 300, 120, 'r', 0.2, 'g', 'hairdryer', 'Ceramic plates heated to 200 degrees C.'],
    ['curling', 'Curling iron', 'care', 100, 120, 'r', 0.2, 'g', 'hairdryer', 'Heated barrel.'],
    ['shaver', 'Electric shaver', 'care', 15, 120, 'e', 0.1, 'g', 'hairdryer', 'Charges a small battery.'],
    ['toothbrush', 'Electric toothbrush', 'care', 2, 120, 'e', 1, 'g', 'hairdryer', 'Inductive charging stand.'],
    ['heatingpad', 'Heating pad', 'care', 60, 120, 'r', 1, '', 'heater', 'Low-power heating wires.'],
    ['massagechair', 'Massage chair', 'care', 200, 120, 'm', 1, '', 'drill', 'Several small motors.'],
    ['cpap', 'CPAP machine', 'care', 60, 120, 'e', 8, 'c', 'laptop', 'Medical air pump: needs reliable power all night.'],
    ['oxygen', 'Oxygen concentrator', 'care', 350, 120, 'm', 24, 'cd', 'drill', 'Life-support equipment: give it its own circuit and backup power.'],
    ['nebuliser', 'Nebuliser', 'care', 60, 120, 'm', 0.3, '', 'drill', 'Small compressor turns medicine into mist.'],
    ['vacuum', 'Upright vacuum cleaner', 'clean', 1200, 120, 'm', 0.3, '', 'drill', 'A high-speed universal motor makes suction.'],
    ['stickvac', 'Cordless vacuum charger', 'clean', 30, 120, 'e', 3, '', 'laptop', 'Charges the battery pack.'],
    ['robotvac', 'Robot vacuum dock', 'clean', 30, 120, 'e', 3, '', 'laptop', 'Charging dock.'],
    ['steammop', 'Steam mop', 'clean', 1500, 120, 'r', 0.3, '', 'kettle', 'Boils water to clean floors.'],
    ['carpetcleaner', 'Carpet cleaner', 'clean', 1200, 120, 'm', 0.5, '', 'drill', 'Suction motor plus pump.'],
    ['airpurifier', 'Air purifier', 'clean', 50, 120, 'm', 12, 'c', 'fan', 'Fan pulls air through a HEPA filter.'],
    ['humidifier', 'Humidifier', 'clean', 40, 120, 'e', 10, 'c', 'fan', 'Ultrasonic mist maker.'],
    ['sewingiron', 'Pressing iron station', 'clean', 1800, 120, 'r', 0.3, '', 'kettle', 'Steam generator iron: 15 A.'],
    ['drill', 'Corded drill', 'tools', 600, 120, 'm', 0.2, '', 'drill', 'Universal motor with a gearbox and chuck.'],
    ['hammerdrill', 'Hammer drill', 'tools', 900, 120, 'm', 0.2, '', 'drill', 'Hammers while it spins to drill concrete.'],
    ['circsaw', 'Circular saw', 'tools', 1800, 120, 'm', 0.2, '', 'drill', 'A 15 A motor: watch the start-up surge on long cords.'],
    ['mitersaw', 'Miter saw', 'tools', 1800, 120, 'm', 0.2, '', 'drill', 'Chop saw for angled cuts.'],
    ['tablesaw', 'Table saw', 'tools', 1800, 120, 'm', 0.5, 'd', 'drill', 'Give it its own 20 A circuit in a workshop.'],
    ['grinder', 'Angle grinder', 'tools', 900, 120, 'm', 0.2, '', 'drill', 'High-speed abrasive disc.'],
    ['benchgrinder', 'Bench grinder', 'tools', 400, 120, 'm', 0.2, '', 'drill', 'Two grinding wheels on one motor.'],
    ['compressor', 'Air compressor (2 HP)', 'tools', 1800, 120, 'c', 0.5, 'd', 'drill', 'Big start-up surge: needs a 20 A circuit.'],
    ['shopvac', 'Shop vacuum', 'tools', 1400, 120, 'm', 0.3, '', 'drill', 'Wet and dry vacuum.'],
    ['heatgun', 'Heat gun', 'tools', 1500, 120, 'h', 0.2, '', 'hairdryer', 'Like a hair dryer but 600 degrees C.'],
    ['welder', 'Stick welder (240 V)', 'tools', 7500, 240, 'h', 0.5, 'd', 'drill', 'Arc welder on a 240 V receptacle.'],
    ['solderiron', 'Soldering iron', 'tools', 60, 120, 'r', 1, '', 'drill', 'Small heater in the tip.'],
    ['batterycharger', 'Tool battery charger', 'tools', 100, 120, 'e', 1, '', 'laptop', 'Charges lithium tool packs.'],
    ['jigsaw', 'Jigsaw', 'tools', 650, 120, 'm', 0.2, '', 'drill', 'Reciprocating blade for curves.'],
    ['router_tool', 'Wood router', 'tools', 1500, 120, 'm', 0.2, '', 'drill', 'High-speed spindle motor.'],
    ['planer', 'Electric planer', 'tools', 750, 120, 'm', 0.2, '', 'drill', 'Rotating cutter head.'],
    ['pressurewash', 'Electric pressure washer', 'outdoor', 1800, 120, 'm', 0.5, 'g', 'drill', 'Outdoors and wet: GFCI is a must.'],
    ['garageopener', 'Garage door opener', 'outdoor', 550, 120, 'm', 0.05, '', 'drill', 'A 1/2 HP motor lifts the door.'],
    ['poolpump', 'Pool pump (1.5 HP)', 'outdoor', 1500, 240, 'm', 8, 'cdgw', 'drill', 'Runs for hours: continuous, GFCI, bonded.'],
    ['hottub', 'Hot tub (6 kW heater)', 'outdoor', 6000, 240, 'r', 3, 'cdgw', 'heater', 'Needs a GFCI disconnect near the tub.'],
    ['wellpump', 'Well pump (1 HP)', 'outdoor', 1000, 240, 'c', 2, 'dw', 'drill', 'Submersible pump on 240 V.'],
    ['sumppump', 'Sump pump (1/2 HP)', 'outdoor', 800, 120, 'c', 1, 'd', 'drill', 'Keeps a basement dry: its own circuit so nothing else trips it.'],
    ['mower', 'Electric lawn mower', 'outdoor', 1500, 120, 'm', 0.5, 'g', 'drill', 'Corded mower: use a heavy outdoor cord.'],
    ['trimmer', 'String trimmer', 'outdoor', 500, 120, 'm', 0.3, 'g', 'drill', 'Spinning nylon line.'],
    ['leafblower', 'Leaf blower', 'outdoor', 1200, 120, 'm', 0.3, 'g', 'drill', 'High-speed fan.'],
    ['ev1', 'EV charger level 1 (12 A)', 'outdoor', 1400, 120, 'p', 8, 'cd', 'laptop', 'Plugs into a normal outlet: slow but simple.'],
    ['ev2', 'EV charger level 2 (40 A)', 'outdoor', 9500, 240, 'p', 4, 'cdw', 'laptop', 'A continuous 40 A load needs a 50 A circuit.'],
    ['bugzapper', 'Bug zapper', 'outdoor', 40, 120, 'e', 10, 'g', 'lamp', 'UV lamp and a high-voltage grid.'],
    ['fountain', 'Garden fountain pump', 'outdoor', 50, 120, 'm', 8, 'cg', 'drill', 'Small submersible pump.'],
    ['gate', 'Electric gate opener', 'outdoor', 300, 120, 'm', 0.05, 'g', 'drill', 'Motor and controller at the gate.'],
    ['borehole', 'Borehole booster pump', 'outdoor', 750, 120, 'c', 2, 'dg', 'drill', 'Pressure pump for a water tank.']
  ];

  var BREAKERS = [15, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  var AWG = ['14', '12', '10', '8', '6', '4', '3'];
  var AMPACITY = { '14': 15, '12': 20, '10': 30, '8': 50, '6': 65, '4': 85, '3': 100 };
  var OHM_PER_KFT = { '14': 2.525, '12': 1.588, '10': 0.999, '8': 0.628, '6': 0.395, '4': 0.249, '3': 0.197 };
  var LENGTHS = [25, 50, 75, 100, 150];
  var MAX_DROP = 0.03;

  function r1(x) { return Math.round(x * 10) / 10; }
  function r2(x) { return Math.round(x * 100) / 100; }

  var LIST = [], MAP = {};
  RAW.forEach(function (a) {
    var k = KINDS[a[5]];
    var o = {
      id: a[0], name: a[1], cat: a[2], watts: a[3], volts: a[4], kind: a[5], hours: a[6], flags: a[7], img: IMG[a[8]] || IMG.outlet, imgKey: a[8], note: a[9],
      pf: k.pf, surge: k.surge,
      dedicated: a[7].indexOf('d') >= 0, gfci: a[7].indexOf('g') >= 0, hardwired: a[7].indexOf('w') >= 0,
      continuous: a[7].indexOf('c') >= 0, smallAppliance: a[7].indexOf('k') >= 0, neutral: a[7].indexOf('n') >= 0
    };
    o.amps = o.watts / (o.volts * o.pf);
    o.va = o.watts / o.pf;
    o.designAmps = o.amps * (o.continuous ? 1.25 : 1);
    o.surgeAmps = o.amps * o.surge;
    o.kwhDay = o.watts * o.hours / 1000;
    var minB = o.smallAppliance || (o.cat === 'care' && o.gfci) || o.cat === 'laundry' && o.volts === 120 && o.dedicated ? 20 : 15;
    o.codeMin = minB;
    o.codeRule = o.smallAppliance ? 'Kitchen countertop circuits are 20 A.' : o.cat === 'care' && o.gfci ? 'Bathroom receptacle circuits are 20 A.' : minB === 20 ? 'The laundry circuit is a dedicated 20 A circuit.' : '';
    o.breaker = BREAKERS.filter(function (b) { return b >= o.designAmps && b >= minB; })[0] || 100;
    o.wire = AWG.filter(function (g) { return AMPACITY[g] >= o.breaker; })[0];
    o.receptacle = receptacleFor(o);
    LIST.push(o); MAP[o.id] = o;
  });

  function receptacleFor(o) {
    if (o.hardwired) return 'Hardwired (no plug)';
    if (o.volts === 120) return o.breaker <= 15 ? 'NEMA 5-15 (standard 15 A)' : 'NEMA 5-20 (20 A, T-slot)';
    if (o.neutral) return 'NEMA 14-' + o.breaker + ' (4-wire 120/240 V)';
    return 'NEMA 6-' + o.breaker + ' (240 V)';
  }
  function byId(id) { return MAP[id] || null; }
  function catById(id) { for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i]; return CATS[0]; }

  // Impedance of an appliance at its rated voltage (series R-L).
  function impedance(a) {
    var z = a.volts * a.volts * a.pf / a.watts;
    var R = z * a.pf, X = z * Math.sqrt(Math.max(0, 1 - a.pf * a.pf));
    return { z: z, R: R, X: X, L: X / (2 * Math.PI * FREQ) };
  }
  function wireOhms(awg, lengthFt) { return OHM_PER_KFT[awg] * lengthFt / 1000; }
  // Voltage drop (fraction) for a load of given amps on a 2-wire run.
  function dropFrac(amps, volts, awg, lengthFt) { return amps * 2 * wireOhms(awg, lengthFt) / volts; }
  // Recommended wire for a run: ampacity >= breaker AND voltage drop <= 3 %.
  function recommendWire(a, lengthFt, breaker) {
    var b = breaker || a.breaker;
    return AWG.filter(function (g) { return AMPACITY[g] >= b && dropFrac(a.amps, a.volts, g, lengthFt) <= MAX_DROP; })[0] || '3';
  }
  function monthlyCost(a, rate) { return a.kwhDay * 30 * rate; }

  /* ------------------------------ Load bench ----------------------------- */
  // circuits: [{ id, volts, breaker, awg, length, tripped, loads: [{ id, on }] }]
  function simulateBench(circuits) {
    var idx = {}, n = 0;
    function X(name) { if (!(name in idx)) idx[name] = ++n; return idx[name]; }
    function seg(id, type, a, b, extra) {
      var p = { id: id, type: type, ax: X(a), ay: 0, bx: X(b), by: 0 };
      if (extra) for (var k in extra) p[k] = extra[k];
      return p;
    }
    var parts = [{ id: 'gnd', type: 'ground', x: X('N0'), y: 0 }];
    var info = [];
    circuits.forEach(function (c, ci) {
      var S = 'S' + ci, A = 'A' + ci, B = 'B' + ci, N = 'N' + ci;
      var rw = Math.max(1e-4, wireOhms(c.awg, c.length));
      parts.push(seg('src' + ci, 'acsrc', S, 'N0', { value: c.volts }));
      parts.push(seg('brk' + ci, 'breaker', S, A, { value: c.breaker, state: c.tripped ? 'open' : 'closed' }));
      parts.push(seg('wh' + ci, 'resistor', A, B, { value: rw }));
      parts.push(seg('wn' + ci, 'resistor', N, 'N0', { value: rw }));
      parts.push(seg('lkA' + ci, 'resistor', A, 'N0', { value: 1e7 }));
      parts.push(seg('lkB' + ci, 'resistor', B, N, { value: 1e7 }));
      var li = [];
      c.loads.forEach(function (ld, k) {
        var a = byId(ld.id);
        var entry = { id: ld.id, on: !!ld.on, a: a, burned: !!ld.burned };
        li.push(entry);
        if (!a || !ld.on || ld.burned) return;
        var zi = impedance(a);
        var M = 'M' + ci + '_' + k;
        if (zi.X > 1e-6) {
          parts.push(seg('ld' + ci + '_' + k, 'resistor', B, M, { value: zi.R }));
          parts.push(seg('lx' + ci + '_' + k, 'inductor', M, N, { value: zi.L }));
        } else parts.push(seg('ld' + ci + '_' + k, 'resistor', B, N, { value: zi.R }));
      });
      info.push({ c: c, loads: li, nodes: { A: A, B: B, N: N } });
    });
    var res = Engine.solveAC(parts, FREQ);
    var nodeOfX = {};
    (res.nodes || []).forEach(function (nd, i) { nodeOfX[nd.x] = i; });
    function V(name) {
      var x = idx[name];
      if (x == null || !(x in nodeOfX)) return { re: 0, im: 0 };
      return res.voltages[nodeOfX[x]] || { re: 0, im: 0 };
    }
    function cabs(z) { return z ? Math.sqrt(z.re * z.re + z.im * z.im) : 0; }
    function cdiff(a, b) { return Math.sqrt(Math.pow(a.re - b.re, 2) + Math.pow(a.im - b.im, 2)); }
    var out = { circuits: [], totalWatts: 0, totalAmps: 0 };
    info.forEach(function (it, ci) {
      var c = it.c;
      var tripNow = !!(res.tripped && res.tripped['brk' + ci]);
      var amps = cabs(res.currents['brk' + ci]);
      var vload = cdiff(V(it.nodes.B), V(it.nodes.N));
      var tripped = c.tripped || tripNow;
      var loads = it.loads.map(function (e, k) {
        if (!e.a) return { id: e.id, amps: 0, watts: 0, volts: 0, ratio: 0 };
        var running = e.on && !e.burned && !tripped;
        var zi = impedance(e.a);
        var I = running ? cabs(res.currents['ld' + ci + '_' + k]) : 0;
        var P = I * I * zi.R;
        return { id: e.id, amps: I, watts: P, volts: running ? vload : 0, ratio: running ? P / e.a.watts : 0, running: running };
      });
      var demand = it.loads.reduce(function (s, e) { return s + (e.a && e.on && !e.burned ? e.a.amps : 0); }, 0);
      var watts = loads.reduce(function (s, l) { return s + l.watts; }, 0);
      out.circuits.push({
        tripped: tripped, tripNow: tripNow && !c.tripped, faultAmps: tripNow ? res.tripped['brk' + ci] : 0,
        amps: tripped ? 0 : amps, demandAmps: demand, vload: tripped ? 0 : vload,
        drop: tripped || !amps ? 0 : Math.max(0, (c.volts - vload) / c.volts),
        watts: tripped ? 0 : watts, loads: loads,
        wireOk: AMPACITY[c.awg] >= c.breaker, wireHot: !tripped && amps > AMPACITY[c.awg],
        loadPct: c.breaker ? (tripped ? 0 : amps / c.breaker) : 0
      });
      if (!tripped) { out.totalWatts += watts; out.totalAmps += amps; }
    });
    return out;
  }

  /* ----------------------------- quiz per appliance ---------------------- */
  function seeded(seed) { var s = seed % 2147483647; if (s <= 0) s += 2147483646; return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; }; }
  function hash(str) { var h = 7; for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 1000003; return h + 11; }
  function shuffleOpts(correct, wrong, rnd, extra) {
    var pool = wrong.concat(extra || []);
    var opts = [correct].concat(pool.filter(function (w, i, arr) { return w !== correct && arr.indexOf(w) === i; }).slice(0, 3));
    for (var i = opts.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = opts[i]; opts[i] = opts[j]; opts[j] = t; }
    return { o: opts, a: opts.indexOf(correct) };
  }
  function quizFor(a) {
    var rnd = seeded(hash(a.id));
    var qs = [];
    function nf(x) { return x < 1 ? String(r2(x)) : String(r1(x)); }
    var amp = nf(a.amps);
    var qa = shuffleOpts(amp + ' A', [nf(a.amps * 2) + ' A', nf(a.amps / 2) + ' A', nf(a.watts / 240 / (a.volts === 240 ? 2 : 1)) + ' A', nf(a.amps * 1.5) + ' A'], rnd, [nf(a.amps * 3) + ' A', nf(a.amps * 4) + ' A', nf(a.amps * 6) + ' A']);
    qs.push({ q: (/^[aeiou]/i.test(a.name) ? 'An ' : 'A ') + a.name.toLowerCase() + ' is rated ' + a.watts + ' W at ' + a.volts + ' V (power factor ' + a.pf + '). About how much current does it draw?', o: qa.o, a: qa.a, why: 'I = P / (V x pf) = ' + a.watts + ' / (' + a.volts + ' x ' + a.pf + ') = ' + amp + ' A.' });
    var qb = shuffleOpts(a.breaker + ' A', BREAKERS.filter(function (b) { return b !== a.breaker; }).sort(function (x, y) { return Math.abs(x - a.breaker) - Math.abs(y - a.breaker); }).map(function (b) { return b + ' A'; }), rnd);
    qs.push({ q: 'What is the smallest correct breaker for its circuit?', o: qb.o, a: qb.a, why: (a.continuous ? 'It is a continuous load, so size for 125 percent: ' + r1(a.amps) + ' x 1.25 = ' + r1(a.designAmps) + ' A. ' : 'It draws ' + r1(a.amps) + ' A. ') + (a.codeRule ? a.codeRule + ' ' : '') + 'The next standard size is ' + a.breaker + ' A, on ' + a.wire + ' AWG copper.' });
    var km = a.kwhDay * 30, kwhM = nf(km);
    var qc = shuffleOpts(kwhM + ' kWh', [nf(km * 10) + ' kWh', nf(km / 4) + ' kWh', nf(a.watts * 30 / 1000) + ' kWh', nf(km * 2.5) + ' kWh'], rnd, [nf(km * 5) + ' kWh', nf(km * 20) + ' kWh', nf(km * 40) + ' kWh']);
    qs.push({ q: 'Used about ' + a.hours + ' hour' + (a.hours === 1 ? '' : 's') + ' a day, how much energy does it use in 30 days?', o: qc.o, a: qc.a, why: a.watts + ' W x ' + a.hours + ' h x 30 days / 1000 = ' + kwhM + ' kWh.' });
    var prot = a.gfci ? 'GFCI protection' : a.dedicated ? 'Its own dedicated circuit' : a.hardwired ? 'Hardwired connection' : 'A normal shared outlet is fine';
    var qd = shuffleOpts(prot, ['GFCI protection', 'Its own dedicated circuit', 'A normal shared outlet is fine', 'Hardwired connection', 'A 240 V circuit'], rnd);
    qs.push({ q: 'Which special requirement applies to it?', o: qd.o, a: qd.a, why: a.gfci ? 'It is used near water or outdoors, so a GFCI must protect people from shock.' : a.dedicated ? 'It is large, runs for long periods or must never be tripped by other loads, so it gets its own circuit.' : a.hardwired ? 'It is wired directly to the circuit with no plug.' : 'At ' + r1(a.amps) + ' A it can share a general-purpose circuit with other small loads.' });
    return qs;
  }

  /* ------------------------------- practice ------------------------------ */
  var PRACTICE = [];
  // 1) Size the circuit: one per appliance.
  LIST.forEach(function (a, i) {
    var len = a.volts === 240 || a.watts >= 1000 ? LENGTHS[(i * 3) % LENGTHS.length] : LENGTHS[i % 3];
    var wire = recommendWire(a, len);
    PRACTICE.push({
      id: 'size-' + a.id, type: 'size', title: 'Size the circuit: ' + a.name, appl: [a.id], length: len,
      level: a.watts >= 3000 ? 'Pro' : a.watts >= 1000 ? 'Intermediate' : 'Beginner',
      answer: { volts: a.volts, breaker: a.breaker, awg: wire },
      brief: 'Install a circuit for a ' + a.name.toLowerCase() + ' (' + a.watts + ' W, ' + a.volts + ' V' + (a.continuous ? ', continuous' : '') + (a.smallAppliance ? ', kitchen countertop' : '') + ') with a ' + len + ' ft cable run. Choose the voltage, breaker and wire gauge, then energise it. It must run without tripping, the wire must be rated for the breaker, and voltage drop must stay at or below 3 percent.'
    });
  });
  // 2) Will it trip? Predict, then switch everything on.
  var small = LIST.filter(function (a) { return a.volts === 120 && a.amps >= 1 && a.amps <= 16; });
  var rndT = seeded(424242);
  var tripN = 0, holdN = 0, guard = 0;
  while ((tripN < 25 || holdN < 25) && guard++ < 4000) {
    var cnt = 2 + Math.floor(rndT() * 3);
    var pick = [];
    while (pick.length < cnt) { var c = small[Math.floor(rndT() * small.length)]; if (pick.indexOf(c) < 0) pick.push(c); }
    var brk = rndT() < 0.5 ? 15 : 20;
    var tot = pick.reduce(function (s, a) { return s + a.amps; }, 0);
    if (Math.abs(tot - brk) < 0.8) continue; // avoid razor-edge cases
    var trips = tot > brk;
    if (trips && tripN >= 25) continue;
    if (!trips && holdN >= 25) continue;
    if (trips) tripN++; else holdN++;
    PRACTICE.push({
      id: 'trip-' + (tripN + holdN), type: 'trip', title: 'Will it trip? ' + pick.map(function (a) { return a.name; }).join(' + '),
      appl: pick.map(function (a) { return a.id; }), breaker: brk, awg: brk === 15 ? '14' : '12', length: 25, level: 'Beginner', answer: { trips: trips },
      brief: 'A ' + brk + ' A circuit on ' + (brk === 15 ? '14' : '12') + ' AWG feeds ' + pick.map(function (a) { return a.name.toLowerCase() + ' (' + a.watts + ' W)'; }).join(', ') + '. Predict: will the breaker hold or trip with everything on? Then switch them all on and see.'
    });
  }
  // 3) Split the load across two 20 A circuits so nothing trips.
  var rndS = seeded(777);
  var mid = LIST.filter(function (a) { return a.volts === 120 && a.amps >= 3 && a.amps <= 16 && !a.dedicated; });
  var splitN = 0; guard = 0;
  while (splitN < 30 && guard++ < 6000) {
    var k = 3 + Math.floor(rndS() * 3);
    var set = [];
    while (set.length < k) { var s2 = mid[Math.floor(rndS() * mid.length)]; if (set.indexOf(s2) < 0) set.push(s2); }
    var total = set.reduce(function (s, a) { return s + a.amps; }, 0);
    if (total <= 20 || total > 39) continue; // must need both circuits, and be solvable
    var best = bestSplit(set, 20);
    if (!best || best.max > 20) continue;
    splitN++;
    PRACTICE.push({
      id: 'split-' + splitN, type: 'split', title: 'Split the load: ' + set.length + ' appliances, two circuits',
      appl: set.map(function (a) { return a.id; }), breaker: 20, awg: '12', length: 25, level: total > 32 ? 'Pro' : 'Intermediate',
      answer: { maxAmps: best.max },
      brief: 'Two 20 A kitchen circuits (A and B). Plug in ' + set.map(function (a) { return a.name.toLowerCase(); }).join(', ') + ' (' + r1(total) + ' A in total) so that both breakers hold with everything running. Keep each circuit under 80 percent (16 A) for 3 stars.'
    });
  }
  function bestSplit(set, brk) {
    var n2 = set.length, best = null;
    for (var mask = 0; mask < (1 << n2); mask++) {
      var A = 0, B = 0;
      for (var i = 0; i < n2; i++) { if (mask & (1 << i)) A += set[i].amps; else B += set[i].amps; }
      var mx = Math.max(A, B);
      if (!best || mx < best.max) best = { max: mx, mask: mask };
    }
    return best;
  }
  PRACTICE.forEach(function (p, i) { p.n = i + 1; });
  var PMAP = {};
  PRACTICE.forEach(function (p) { PMAP[p.id] = p; });

  // Grade a size challenge from the learner's choices (and an actual bench solve).
  function gradeSize(p, choice) {
    var a = byId(p.appl[0]);
    var items = [];
    function add(ok, title, detail) { items.push({ ok: !!ok, title: title, detail: detail || '' }); }
    var sim = simulateBench([{ volts: choice.volts, breaker: choice.breaker, awg: choice.awg, length: p.length, loads: [{ id: a.id, on: true }] }]);
    var c = sim.circuits[0];
    var voltsOk = choice.volts === a.volts;
    add(voltsOk, 'Correct supply voltage (' + a.volts + ' V)', voltsOk ? '' : (choice.volts > a.volts ? 'A 120 V appliance on 240 V gets 4 times its power: it burns out.' : 'A 240 V appliance on 120 V gets only a quarter of its power: it barely works.'));
    add(!c.tripped, 'Breaker holds with the appliance running', c.tripped ? 'Tripped at ' + r1(c.faultAmps) + ' A.' : r1(c.amps) + ' A on a ' + choice.breaker + ' A breaker.');
    var needB = a.designAmps;
    var minB = a.breaker;
    add(choice.breaker >= needB && choice.breaker >= a.codeMin, 'Breaker sized for the load' + (a.continuous ? ' (125 percent for a continuous load)' : '') + (a.codeMin === 20 ? ' and the 20 A circuit rule' : ''),
      choice.breaker < needB ? 'Needs at least ' + r1(needB) + ' A.' : (choice.breaker < a.codeMin ? a.codeRule : ''));
    add(AMPACITY[choice.awg] >= choice.breaker, 'Wire rated for the breaker', choice.awg + ' AWG carries ' + AMPACITY[choice.awg] + ' A' + (AMPACITY[choice.awg] < choice.breaker ? ': the wire would overheat before a ' + choice.breaker + ' A breaker trips.' : '.'));
    var dropNow = dropFrac(a.amps, a.volts, choice.awg, p.length);
    add(dropNow <= MAX_DROP + 1e-9, 'Voltage drop at or below 3 percent', r1(dropNow * 100) + ' percent over ' + p.length + ' ft of ' + choice.awg + ' AWG.');
    var pass = items.every(function (x) { return x.ok; });
    var exact = choice.breaker === minB && choice.awg === p.answer.awg;
    var stars = !pass ? 0 : exact ? 3 : 2;
    return { pass: pass, stars: stars, items: items, sim: sim, exact: exact };
  }

  return {
    LIST: LIST, CATS: CATS, KINDS: KINDS, IMG: IMG, BREAKERS: BREAKERS, AWG: AWG, AMPACITY: AMPACITY, LENGTHS: LENGTHS, MAX_DROP: MAX_DROP,
    PRACTICE: PRACTICE, practiceById: function (id) { return PMAP[id] || null; },
    byId: byId, catById: catById, impedance: impedance, wireOhms: wireOhms, dropFrac: dropFrac, recommendWire: recommendWire,
    monthlyCost: monthlyCost, simulateBench: simulateBench, quizFor: quizFor, gradeSize: gradeSize, bestSplit: bestSplit, r1: r1, r2: r2
  };
});
