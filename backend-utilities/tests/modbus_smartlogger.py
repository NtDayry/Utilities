"""ทดสอบ Modbus TCP: fake server ตอบค่าดิบจาก docs/SmartLogger3000_Register_Map.xlsx → ชุด register → point_metrics

รัน: cd backend-utilities && python tests/modbus_smartlogger.py   (ต้องมี openpyxl)
"""
import asyncio, os, struct, sys, openpyxl
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from app.utilities.modbus.client import ModbusTcpClient, read_specs, plan
from app.utilities.modbus.poller import specs_of, ModbusPoller
from app.utilities.modbus.templates import TEMPLATES
from app.utilities.points.model import normalize_point, validate_point, point_metrics, is_connected

wb = openpyxl.load_workbook(os.path.join(ROOT, '..', 'docs', 'SmartLogger3000_Register_Map.xlsx'), data_only=True)
UNITS = {'SmartLogger': 0, 'Inverter 1': 1, 'Inverter 2': 2, 'Inverter 3': 3, 'Power meter': 4, 'EMI sensor': 9, 'Unit 10': 10}
REGS = {}   # (unit, addr) -> u16
EXPECT = {} # (unit, addr) -> current value text
for title, unit in UNITS.items():
    ws = wb[title]
    for r in list(ws.iter_rows(values_only=True))[1:]:
        if r[0] is None or r[8] is None: continue
        addr = int(r[0]); raw = [int(x) for x in str(r[8]).split()]
        for i, v in enumerate(raw): REGS[(unit, addr + i)] = v
        EXPECT[(unit, addr)] = r[9]
calls = []
async def handle(reader, writer):
    try:
        while True:
            head = await reader.readexactly(7)
            tid, proto, length, unit = struct.unpack('>HHHB', head)
            body = await reader.readexactly(length - 1)
            fn, addr, count = struct.unpack('>BHH', body)
            calls.append((unit, addr, count))
            regs = [REGS.get((unit, a)) for a in range(addr, addr + count)]
            if any(v is None for v in regs):  # address ที่ไม่มี → exception 2 (เหมือนอุปกรณ์จริง)
                pdu = struct.pack('>BB', fn | 0x80, 2)
            else:
                pdu = struct.pack('>BB', fn, count * 2) + struct.pack(f'>{count}H', *regs)
            writer.write(struct.pack('>HHHB', tid, 0, len(pdu) + 1, unit) + pdu)
            await writer.drain()
    except asyncio.IncompleteReadError:
        pass

async def main():
    srv = await asyncio.start_server(handle, '127.0.0.1', 0)
    port = srv.sockets[0].getsockname()[1]
    tpl = TEMPLATES['huawei_smartlogger3000']
    cfg = normalize_point('solar', {'id': 'solar_fac', 'name': 'x', 'source': 'modbus', 'modbus': {**tpl['modbus'], 'host': '127.0.0.1', 'port': port}, 'fields': tpl['fields'], 'tariff': 4.2})
    assert validate_point(cfg) == {}, validate_point(cfg)
    assert is_connected(cfg) and cfg['tariff'] == 4.2 and len(cfg['fields']) == len(tpl['fields'])
    assert all('reg' in f for f in cfg['fields'])
    specs = specs_of(cfg, only_enabled=False)
    print('batches', [(b.unit, b.start, b.count, len(b.items)) for b in plan(specs)])
    c = ModbusTcpClient('127.0.0.1', port, 2)
    split = set()
    vals, errs = await read_specs(c, specs, split)
    print('errors', errs, 'split', split)
    m = point_metrics('solar', cfg, vals)
    bad = []
    for f in cfg['fields']:
        r = f['reg']; exp = EXPECT.get((r['unit'], r['addr']))
        got = (vals.get(f['key']) * f['scale']) if vals.get(f['key']) is not None else None
        e = None if exp in (None, 'N/A') else float(str(exp).split()[0])
        ok = (e is None and got is None) or (e is not None and got is not None and abs(got - e) < 1e-6 * max(1, abs(e)))
        if not ok: bad.append((f['key'], exp, got))
    print('mismatch', bad)
    print({k: round(v, 3) for k, v in m.items() if k in ('kw', 'kwh_total', 'kwh_today', 'grid_kw', 'load_kw', 'grid_import_kwh', 'grid_export_kwh', 'irradiance', 'inv1_temp', 'inv1_fault', 'rated_kw')})
    n_calls = len(calls)
    vals2, _ = await read_specs(c, specs, split)
    print('requests first', n_calls, 'second', len(calls) - n_calls)
    assert vals2 == vals
    # poller → handler
    got = []
    p = ModbusPoller()
    async def h(ref, data, at): got.append((ref, data))
    p.set_handler(h)
    cfg2 = {**cfg, 'modbus': {**cfg['modbus'], 'pollSec': 1}}
    await p.sync({'solar': {'solar_fac': cfg2}})
    await asyncio.sleep(1.5)
    await p.sync({'solar': {}})
    print('poller deliveries', len(got), got[0][0], len(got[0][1]))
    # ต่อไม่ติด → status error
    cfg3 = {**cfg, 'modbus': {**cfg['modbus'], 'port': 1, 'pollSec': 1, 'timeoutSec': 0.5}}
    await p.sync({'solar': {'solar_fac': cfg3}})
    await asyncio.sleep(0.8)
    print('status', p.status)
    await p.stop()
    # validation
    bad_cfg = normalize_point('solar', {'id': 'a', 'name': 'a', 'source': 'modbus', 'modbus': {'host': 'bad host!'}, 'fields': [{'key': 'kw', 'path': ''}]})
    print('validate bad', validate_point(bad_cfg))
    mq = normalize_point('solar', {'id': 'a', 'name': 'a', 'fields': [{'key': 'kw', 'path': 'p.kw'}]})
    print('mqtt default', mq['source'], mq['modbus'], validate_point(mq), point_metrics('solar', mq, {'p': {'kw': 3}}))
    await c.close(); srv.close()
asyncio.run(main())
