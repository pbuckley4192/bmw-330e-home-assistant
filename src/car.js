// BMW 330e iPerformance (F30), read from the BMW CarData integration:
// https://github.com/kvanbiesen/bmw-cardata-ha
import { day, register } from './core.js';
import glb from './car.glb';

const RIGHT_HAND = ['IE', 'GB', 'UK', 'MT', 'CY', 'AU', 'NZ', 'ZA', 'JP', 'IN', 'SG', 'MY', 'TH', 'HK'];
const basics = (r) => r.obj('metadata')?.attributes.vehicle_basic_data ?? {};
const sessions = (r) => r.obj('sessions')?.attributes.sessions ?? [];

// BMW leaves readings out of some charges, so nothing in one can be counted on.
const known = Number.isFinite;
const filled = (s) => (known(s.displayedStartSoc) && known(s.displayedSoc) ? `${s.displayedStartSoc}% to ${s.displayedSoc}%` : undefined);

// What a charge really takes from the wall per 1% of battery, losses included.
function perPercent(r) {
  let kwh = 0;
  let pct = 0;
  for (const s of sessions(r)) {
    const gain = s.displayedSoc - s.displayedStartSoc;
    if (gain >= 10 && s.energyConsumedFromPowerGridKwh > 0) { kwh += s.energyConsumedFromPowerGridKwh; pct += gain; }
  }
  if (pct) return kwh / pct;
  const [content, soc] = [r.kwh('content'), r.num('soc')];
  return content && soc ? content / soc / 0.88 : 0.058;
}

// How full the tank is. The F30 330e's holds 41 litres.
function fuelLevel(r) {
  const litres = r.num('fuel');
  return litres === undefined ? undefined : Math.min(100, (litres / (r.config.tank ?? 41)) * 100);
}

// Every condition-based service item the car reports, whatever it's called.
function services(r) {
  return Object.values(r.hass.states).filter((s) => s.attributes.cbs_id !== undefined
    && s.entity_id.includes('_service_') && r.mine(s.entity_id));
}

function tiles(r, v) {
  const out = [];
  const price = r.price();
  const cost = (kwh) => (price === undefined ? '' : ` · ≈${r.money(kwh * price)}`);
  const need = Math.max(0, (v.target ?? 100) - (v.soc ?? 100));
  const kwh = need * perPercent(r);
  if (v.soc !== undefined) {
    out.push(need < 1
      ? { icon: 'mdi:battery-check', title: 'Charged', sub: `At ${Math.round(v.soc)}%`, tone: 'good', entity: r.id('soc') }
      : { icon: 'mdi:battery-charging', title: `Fill up ≈${kwh.toFixed(1)} kWh`, sub: `${Math.round(need)}% to go${cost(kwh)}`, entity: r.id('soc') });
  }
  const last = sessions(r)[0];
  if (last) {
    const used = last.energyConsumedFromPowerGridKwh;
    out.push({
      icon: 'mdi:ev-station', title: known(used) ? `Charged ${used.toFixed(1)} kWh` : 'Charged', entity: r.id('sessions'),
      sub: [filled(last), day(last.startTime * 1000)].filter(Boolean).join(' · ') + (known(used) ? cost(used) : ''),
    });
  }
  const fuel = r.num('fuel');
  if (fuel !== undefined) {
    out.push({ icon: 'mdi:gas-station', title: `${Math.round(fuel)} L petrol`, sub: `${r.dist(r.km('fuel_range'))} on petrol`, tone: r.km('fuel_range') < 80 ? 'warn' : undefined, entity: r.id('fuel') });
  }
  const due = services(r).filter((s) => !['OK', 'unknown', 'unavailable'].includes(s.state));
  if (due.length) {
    const short = (s) => ({ 'Statutory vehicle inspection': 'NCT / MOT' }[s.attributes.title] ?? s.attributes.title ?? 'Service');
    const late = due.filter((s) => s.state === 'OVERDUE');
    out.push({ icon: 'mdi:car-wrench', title: late.length ? `${late.length} overdue` : 'Service due', sub: (late.length ? late : due).map(short).join(', '), tone: late.length ? 'bad' : 'warn', entity: (late[0] ?? due[0]).entity_id });
  } else if (services(r).length) {
    out.push({ icon: 'mdi:car-wrench', title: 'Service', sub: 'Nothing due', tone: 'good', entity: r.id('service_due') });
  }
  const tyres = r.text('tyres');
  if (tyres && tyres !== 'OK') out.push({ icon: 'mdi:car-tire-alert', title: 'Check tyres', sub: tyres, tone: 'bad', entity: r.id('tyres') });
  // The 12V reading only arrives now and then, so leave it out once it's a month old.
  const volts = r.fresh('volts', 30);
  if (volts !== undefined) {
    const tone = volts < 12 ? 'bad' : volts < 12.4 ? 'warn' : 'good';
    out.push({ icon: 'mdi:car-battery', title: `12V ${{ bad: 'low', warn: 'fair', good: 'good' }[tone]}`, sub: `${volts.toFixed(1)} V`, tone, entity: r.id('volts') });
  }
  return out;
}

register({
  type: 'bmw-330e',
  name: 'BMW 330e',
  url: 'https://github.com/pbuckley4192/bmw-330e-home-assistant',
  platform: 'cardata',
  prefix: '330e_iperformance',
  options: {
    steering: { label: 'Steering wheel', help: 'Taken from the car\'s country if you leave this empty', selector: { select: { mode: 'dropdown', options: ['right', 'left'] } } },
    tank: { label: 'Fuel tank, litres', selector: { number: { min: 1, max: 200, mode: 'box' } } },
  },
  low: 10,
  listTitle: 'Latest charges',
  counters: ['odometer', 'charged'],
  paints: {
    'black sapphire': '#0d1015', 'jet black': '#050506', white: '#e9ebec', 'mineral grey': '#4b5058', silver: '#a9aeb4',
    estoril: '#15429b', mediterranean: '#1f3a5f', imperial: '#141b30', melbourne: '#8e1520', bronze: '#4a3c33', platinum: '#7b7268',
  },
  entities: {
    soc: ['sensor', 'battery_ev_state_of_charge'],
    target: ['sensor', 'battery_ev_target_state_of_charge'],
    content: ['sensor', 'battery_hv_energy_content'],
    range: ['sensor', 'range_ev_remaining_range'],
    fuel_range: ['sensor', 'range_fuel_tank'],
    fuel: ['sensor', 'range_tank_level'],
    charging: ['sensor', 'charging_ev_charging_state'],
    plug: ['sensor', 'charging_port_plug_state'],
    amps: ['sensor', 'charging_ev_ac_charging_current'],
    volts_ac: ['sensor', 'charging_ev_ac_charging_voltage'],
    minutes: ['sensor', 'charging_ev_time_to_full_charge'],
    lock: ['sensor', 'doors_overall_state'],
    moving: ['binary_sensor', 'vehicle_motion_state'],
    location: ['device_tracker', 'location'],
    door_driver: ['binary_sensor', 'door_state_front_driver'],
    door_passenger: ['binary_sensor', 'door_state_front_passenger'],
    door_rear_driver: ['binary_sensor', 'door_state_rear_driver'],
    door_rear_passenger: ['binary_sensor', 'door_state_rear_passenger'],
    bonnet: ['binary_sensor', 'hood_state'],
    boot: ['binary_sensor', 'tailgate_state'],
    boot_door: ['binary_sensor', 'tailgate_door_state'],
    window_1: ['sensor', 'window_state_front_driver'],
    window_2: ['sensor', 'window_state_front_passenger'],
    window_3: ['sensor', 'window_state_rear_driver'],
    window_4: ['sensor', 'window_state_rear_passenger'],
    odometer: ['sensor', 'vehicle_mileage'],
    charged: ['sensor', 'charging_history_energy'],
    sessions: ['sensor', 'charging_history'],
    tyres: ['sensor', 'tyre_diagnosis'],
    volts: ['sensor', 'battery_voltage_12v'],
    service_due: ['binary_sensor', 'service_due'],
    metadata: ['sensor', 'vehicle_metadata'],
  },

  read(r) {
    const charging = /^CHARGING_?ACTIVE$|^CHARGING$/.test(r.text('charging') ?? '');
    const kw = ((r.num('amps') ?? 0) * (r.num('volts_ac') ?? 0)) / 1000;
    const steering = r.config.steering ?? (RIGHT_HAND.includes(basics(r).country) ? 'right' : 'left');
    const [d, p] = steering === 'right' ? ['r', 'l'] : ['l', 'r'];
    const ev = r.km('range');
    const fuel = r.km('fuel_range');
    const lock = r.text('lock');
    return {
      soc: r.num('soc'),
      target: r.num('target'),
      range: ev,
      totalRange: ev === undefined && fuel === undefined ? undefined : (ev ?? 0) + (fuel ?? 0),
      plugged: charging || r.text('plug') === 'CONNECTED',
      plugSeen: Math.max(r.seen('plug') ?? 0, r.seen('charging') ?? 0),
      charging,
      finished: /ENDED|FINISHED|FULL/.test(r.text('charging') ?? ''),
      kw,
      minutes: charging ? r.fresh('minutes', 0.25) : undefined,
      driving: r.on('moving'),
      place: r.text('location'),
      locked: lock === undefined ? undefined : lock === 'LOCKED' || lock === 'SECURED',
      windows: [1, 2, 3, 4].filter((n) => !['CLOSED', undefined].includes(r.text(`window_${n}`))).length,
      panels: {
        [`door_f${d}`]: r.on('door_driver'), [`door_f${p}`]: r.on('door_passenger'),
        [`door_r${d}`]: r.on('door_rear_driver'), [`door_r${p}`]: r.on('door_rear_passenger'),
        bonnet: r.on('bonnet'), boot: r.on('boot') || r.on('boot_door'),
      },
      paint: basics(r).color,
      updated: Math.max(...['soc', 'odometer', 'lock', 'plug', 'fuel'].map((k) => r.sent(k) ?? 0)) || undefined,
    };
  },

  // It runs on both, so show both. BMW sends litres, not a percentage.
  gauges: (r, v) => {
    const km = r.km('fuel_range');
    return [
      { key: 'soc', name: 'Battery', icon: 'mdi:battery', level: v.soc, low: v.soc < 10, limit: v.target },
      { key: 'fuel', name: 'Petrol', icon: 'mdi:gas-station', kind: 'fuel', level: fuelLevel(r), low: km < 80 },
    ];
  },

  stats: (r, v) => [
    ['soc', v.soc === undefined ? '–' : `${Math.round(v.soc)}%`, 'Battery'],
    ['range', r.dist(v.range), 'Electric'],
    ['fuel', r.num('fuel') === undefined ? '–' : `${Math.round(r.num('fuel'))} L`, r.num('fuel') === undefined ? 'Petrol' : `Petrol · ${Math.round(fuelLevel(r))}%`],
    ['fuel_range', r.dist(r.km('fuel_range')), 'On petrol'],
    v.charging && v.session ? ['charging', `${v.session.toFixed(1)} kWh`, 'This charge'] : undefined,
  ],
  tiles,

  period: (r, p) => [
    [r.dist(p.distance ?? 0), 'Driven'],
    p.charged === undefined ? undefined : [`${p.charged.toFixed(1)} kWh`, 'Charged'],
    p.charged && r.price() !== undefined ? [`≈${r.money(p.charged * r.price())}`, 'Charging cost'] : undefined,
  ],

  list: (r) => [...sessions(r)].sort((a, b) => b.startTime - a.startTime).map((s) => {
    const start = new Date(s.startTime * 1000);
    const price = r.price();
    const kwh = s.energyConsumedFromPowerGridKwh;
    const sec = s.totalChargingDurationSec;
    const average = sec > 0 ? `${(kwh / (sec / 3600)).toFixed(1)} kW average` : '';
    return [
      `${day(start)}, ${start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`,
      [filled(s), known(sec) && `${Math.round(sec / 60)} min`].filter(Boolean).join(' · '),
      ...(known(kwh) ? [`${kwh.toFixed(1)} kWh`, price === undefined ? average : `≈${r.money(kwh * price)}`] : ['–', '']),
    ];
  }),

  model: {
    glb,
    title: 'BMW M3 Sedan topaz blue car',
    author: 'stefrolland',
    source: 'https://sketchfab.com/3d-models/bmw-m3-sedan-topaz-blue-car-981462d1149b48628fc3d8d993a3f959',
    paintLook: [0.75, 0.28],
    // Metres: +z is the front, +x is the car's left, y = 0 is the ground.
    port: [0.804, 0.787, 1.075],
    portAz: 0.95,
    restAz: 0.85, // when nothing's happening but the zappi is in view
    // Where the zappi stands, which way it faces, and where its cable lies on the ground, car end first.
    charger: { at: [0.7, 3.0], face: 0.75, cable: [[1.2, 1.25], [1.42, 1.9], [1.35, 2.6], [1.1, 3.05]] },
    lamp: [0.64, 0.66, 2.1],
    axles: { front: 1.515, rear: -1.275 },
    hinges: {
      port: [[0.862, 0, 1.187], 'y', -1.95],
      door_fl: [[0.86, 0, 0.9], 'y', -1], door_fr: [[-0.86, 0, 0.9], 'y', 1],
      door_rl: [[0.86, 0, -0.2], 'y', -1], door_rr: [[-0.86, 0, -0.2], 'y', 1],
      bonnet: [[0, 0.98, 0.95], 'x', -0.75], boot: [[0, 1.06, -1.72], 'x', 1.1],
    },
  },
});
