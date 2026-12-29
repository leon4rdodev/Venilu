import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initTestDb, closeTestDb } from '../../../../test/db';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  let service: SettingsService;

  beforeAll(async () => {
    await initTestDb();
    service = new SettingsService();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('creates defaults on first get (auto_backup daily, retention 7)', async () => {
    const settings = await service.get();
    expect(settings.business_name).toBe('Venilu');
    expect(settings.paper_size).toBe('80mm');
    expect(settings.auto_backup).toBe('daily');
    expect(Number(settings.auto_backup_retention)).toBe(7);
    expect(Number(settings.ui_scale)).toBe(1);
  });

  it('persists whitelisted fields including the new ones', async () => {
    await service.update({
      business_name: 'Colmado Prueba',
      receipt_footer: 'Gracias!\nVuelva pronto',
      auto_backup: 'weekly',
      auto_backup_retention: 3,
    });
    const settings = await service.get();
    expect(settings.business_name).toBe('Colmado Prueba');
    expect(settings.receipt_footer).toContain('Vuelva pronto');
    expect(settings.auto_backup).toBe('weekly');
    expect(Number(settings.auto_backup_retention)).toBe(3);
  });

  it('ignores non-whitelisted fields', async () => {
    await service.update({ id: 99, evil_field: 'x' } as never);
    const settings = await service.get();
    expect(settings.id).toBe(1);
    expect((settings as never)['evil_field']).toBeUndefined();
  });

  it('rejects invalid paper_size, auto_backup and retention', async () => {
    await expect(service.update({ paper_size: 'A4' })).rejects.toThrow();
    await expect(service.update({ auto_backup: 'hourly' })).rejects.toThrow();
    await expect(service.update({ auto_backup_retention: 0 } as never)).rejects.toThrow();
    await expect(service.update({ auto_backup_retention: 99 } as never)).rejects.toThrow();
  });

  it('persists ui_scale and rounds it to 2 decimals', async () => {
    await service.update({ ui_scale: 1.25 } as never);
    const settings = await service.get();
    expect(Number(settings.ui_scale)).toBe(1.25);

    await service.update({ ui_scale: 0.83 } as never);
    expect(Number((await service.get()).ui_scale)).toBe(0.83);
  });

  it('rejects ui_scale outside 0.75–1.5 and non-numeric values', async () => {
    await expect(service.update({ ui_scale: 0.5 } as never)).rejects.toThrow();
    await expect(service.update({ ui_scale: 2 } as never)).rejects.toThrow();
    await expect(service.update({ ui_scale: 'grande' } as never)).rejects.toThrow();
  });

  it('strips path components from logo_filename', async () => {
    await service.update({ logo_filename: '../../etc/passwd' });
    const settings = await service.get();
    expect(settings.logo_filename).toBe('passwd');
  });

  it('persists quick sale settings', async () => {
    await service.update({ quick_sale_enabled: true, quick_sale_payment_method: 'cash' });
    const settings = await service.get();
    expect(settings.quick_sale_enabled).toBe(true);
    expect(settings.quick_sale_payment_method).toBe('cash');

    await service.update({ quick_sale_enabled: false });
    expect((await service.get()).quick_sale_enabled).toBe(false);
  });

  it('rejects invalid quick_sale_payment_method', async () => {
    await expect(service.update({ quick_sale_payment_method: 'crypto' } as never)).rejects.toThrow();
  });

  it('persists auto sale settings', async () => {
    await service.update({ auto_sale_enabled: true, auto_sale_payment_method: 'card' });
    const settings = await service.get();
    expect(settings.auto_sale_enabled).toBe(true);
    expect(settings.auto_sale_payment_method).toBe('card');

    await service.update({ auto_sale_enabled: false });
    expect((await service.get()).auto_sale_enabled).toBe(false);
  });

  it('rejects invalid auto_sale_payment_method', async () => {
    await expect(service.update({ auto_sale_payment_method: 'crypto' } as never)).rejects.toThrow();
  });

  it('persists POS sound settings and clamps volume', async () => {
    await service.update({
      sound_enabled: true,
      sound_volume: 0.8,
      sound_add_product: false,
      sound_sale_complete: false,
    });
    const settings = await service.get();
    expect(settings.sound_enabled).toBe(true);
    expect(Number(settings.sound_volume)).toBe(0.8);
    expect(settings.sound_add_product).toBe(false);
    expect(settings.sound_sale_complete).toBe(false);
  });

  it('rejects sound_volume outside 0–1 and non-numeric values', async () => {
    await expect(service.update({ sound_volume: 1.5 } as never)).rejects.toThrow();
    await expect(service.update({ sound_volume: -0.1 } as never)).rejects.toThrow();
    await expect(service.update({ sound_volume: 'alto' } as never)).rejects.toThrow();
  });

  it('truncates receipt_footer to 300 chars', async () => {
    await service.update({ receipt_footer: 'x'.repeat(500) });
    const settings = await service.get();
    expect(settings.receipt_footer).toHaveLength(300);
  });
});
