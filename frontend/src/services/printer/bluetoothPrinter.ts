import type { ReceiptPayload } from '@/types/api';

interface BluetoothGattCharacteristicLike {
  writeValue: (value: BufferSource) => Promise<void>;
}

interface BluetoothGattServiceLike {
  getCharacteristic: (uuid: string) => Promise<BluetoothGattCharacteristicLike>;
}

interface BluetoothGattServerLike {
  connected: boolean;
  connect: () => Promise<BluetoothGattServerLike>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<BluetoothGattServiceLike>;
}

interface BluetoothDeviceLike {
  id: string;
  name?: string;
  gatt: BluetoothGattServerLike;
  addEventListener: (event: string, listener: () => void) => void;
  watchAdvertisements?: () => Promise<void>;
}

interface NavigatorBluetoothLike {
  requestDevice: (options: {
    acceptAllDevices: boolean;
    optionalServices: string[];
  }) => Promise<BluetoothDeviceLike>;
  getDevices?: () => Promise<BluetoothDeviceLike[]>;
}

function getBluetooth(): NavigatorBluetoothLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { bluetooth?: NavigatorBluetoothLike };
  return nav.bluetooth ?? null;
}

const PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

const PRINTER_CHARACTERISTICS = [
  '00002af1-0000-1000-8000-00805f9b34fb',
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  '49535343-8841-43f4-a8d4-ecbe34729bb3',
];

const STORAGE_ID_KEY = 'glaeze_last_printer_id';
const STORAGE_NAME_KEY = 'glaeze_last_printer_name';

export class ThermalPrinterService {
  private device: BluetoothDeviceLike | null = null;
  private server: BluetoothGattServerLike | null = null;
  private characteristic: BluetoothGattCharacteristicLike | null = null;
  private listeningDeviceId: string | null = null;
  private isPrinting = false;
  private manuallyDisconnected = false;
  private reconnectPromise: Promise<{ success: boolean; name?: string; error?: string }> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private listeners = new Set<(connected: boolean, name: string | null) => void>();

  private readonly handleDisconnected = () => {
    this.server = null;
    this.characteristic = null;
    this.emit();

    if (!this.manuallyDisconnected && this.getSavedPrinterId()) {
      this.scheduleSilentReconnect();
    }
  };

  onStatusChange(cb: (connected: boolean, name: string | null) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private clearRetryTimer() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleSilentReconnect() {
    this.clearRetryTimer();
    const delays = [2000, 5000, 10000];
    if (this.retryAttempt >= delays.length) return;
    const delay = delays[this.retryAttempt];
    this.retryAttempt += 1;

    this.retryTimer = setTimeout(() => {
      if (this.manuallyDisconnected || this.isConnected()) return;
      void this.autoConnect({ attempts: 1, silent: true });
    }, delay);
  }

  private attachDisconnectListener(device: BluetoothDeviceLike) {
    if (this.listeningDeviceId === device.id) return;
    device.addEventListener('gattserverdisconnected', this.handleDisconnected);
    this.listeningDeviceId = device.id;
  }

  private emit() {
    const connected = Boolean(this.characteristic && this.device?.gatt.connected);
    const name = this.device?.name || localStorage.getItem(STORAGE_NAME_KEY) || null;
    this.listeners.forEach((cb) => cb(connected, connected ? name : null));
  }

  isConnected(): boolean {
    return Boolean(this.characteristic && this.device?.gatt.connected);
  }

  getConnectedPrinterName(): string | null {
    if (!this.isConnected()) return null;
    return this.device?.name || localStorage.getItem(STORAGE_NAME_KEY) || 'VSC MP-58A';
  }

  getSavedPrinterId(): string | null {
    return localStorage.getItem(STORAGE_ID_KEY);
  }

  getSavedPrinterName(): string | null {
    return localStorage.getItem(STORAGE_NAME_KEY);
  }

  hasSavedPrinter(): boolean {
    return Boolean(this.getSavedPrinterId() || this.getSavedPrinterName());
  }

  isManuallyDisconnected(): boolean {
    return this.manuallyDisconnected;
  }

  supportsAutoConnect(): boolean {
    const bluetooth = getBluetooth();
    return Boolean(bluetooth && typeof bluetooth.getDevices === 'function');
  }

  private async bindDeviceCharacteristics(server: BluetoothGattServerLike) {
    let serviceFound: BluetoothGattServiceLike | null = null;
    for (const uuid of PRINTER_SERVICES) {
      try {
        serviceFound = await server.getPrimaryService(uuid);
        break;
      } catch {
        // try next UUID
      }
    }
    if (!serviceFound) {
      throw new Error('Layanan printer ESC/POS tidak ditemukan. Pastikan printer VSC MP-58A aktif.');
    }

    let charFound: BluetoothGattCharacteristicLike | null = null;
    for (const uuid of PRINTER_CHARACTERISTICS) {
      try {
        charFound = await serviceFound.getCharacteristic(uuid);
        break;
      } catch {
        // try next UUID
      }
    }
    if (!charFound) {
      throw new Error('Characteristic Bluetooth printer tidak ditemukan.');
    }
    return charFound;
  }

  async connect(): Promise<{ success: boolean; name?: string; error?: string }> {
    this.manuallyDisconnected = false;
    this.clearRetryTimer();
    this.retryAttempt = 0;

    try {
      const bluetooth = getBluetooth();
      if (!bluetooth) {
        throw new Error('Web Bluetooth tidak didukung browser ini. Gunakan Chrome di HTTPS/localhost.');
      }

      const device = await bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: PRINTER_SERVICES,
      });

      this.device = device;
      this.attachDisconnectListener(device);

      this.server = await device.gatt.connect();
      this.characteristic = await this.bindDeviceCharacteristics(this.server);

      localStorage.setItem(STORAGE_ID_KEY, device.id);
      localStorage.setItem(STORAGE_NAME_KEY, device.name || 'VSC MP-58A');
      this.emit();

      return { success: true, name: device.name || 'VSC MP-58A' };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal menghubungkan printer Bluetooth.';
      // Keep existing active connection if user simply cancelled the picker dialog
      if (!this.isConnected()) {
        this.device = null;
        this.server = null;
        this.characteristic = null;
        this.emit();
      }
      return {
        success: false,
        error: message,
      };
    }
  }

  async autoConnect(options?: {
    attempts?: number;
    silent?: boolean;
  }): Promise<{ success: boolean; name?: string; error?: string }> {
    if (this.isConnected()) {
      return { success: true, name: this.getConnectedPrinterName() || 'VSC MP-58A' };
    }

    if (this.reconnectPromise) {
      return this.reconnectPromise;
    }

    const attempts = Math.max(1, options?.attempts ?? 3);
    const silent = options?.silent ?? false;

    if (!silent) {
      this.manuallyDisconnected = false;
      this.retryAttempt = 0;
      this.clearRetryTimer();
    }

    this.reconnectPromise = (async () => {
      try {
        const bluetooth = getBluetooth();
        if (!bluetooth || !bluetooth.getDevices) {
          return { success: false, error: 'Auto-reconnect tidak didukung browser ini.' };
        }

        const devices = await bluetooth.getDevices();
        if (!devices.length) {
          return { success: false, error: 'Belum ada printer yang pernah dipasangkan.' };
        }

        const lastId = this.getSavedPrinterId();
        const target = devices.find((d) => d.id === lastId) || devices[0];

        this.device = target;
        this.attachDisconnectListener(target);

        try {
          await target.watchAdvertisements?.();
        } catch {
          // optional
        }

        let connected = false;
        for (let i = 0; i < attempts; i++) {
          if (this.isConnected()) {
            connected = true;
            break;
          }
          try {
            this.server = await target.gatt.connect();
            connected = true;
            break;
          } catch {
            if (i < attempts - 1) {
              await new Promise((r) => setTimeout(r, 700));
            }
          }
        }

        if (!connected || !this.server) {
          throw new Error('Gagal menyambung ulang ke printer. Pastikan printer menyala di dekat tablet.');
        }

        this.characteristic = await this.bindDeviceCharacteristics(this.server);
        this.manuallyDisconnected = false;
        this.retryAttempt = 0;
        this.clearRetryTimer();

        localStorage.setItem(STORAGE_ID_KEY, target.id);
        localStorage.setItem(STORAGE_NAME_KEY, target.name || 'VSC MP-58A');
        this.emit();

        return { success: true, name: target.name || 'VSC MP-58A' };
      } catch (error) {
        this.emit();
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Auto-reconnect printer gagal.',
        };
      } finally {
        this.reconnectPromise = null;
      }
    })();

    return this.reconnectPromise;
  }

  disconnect() {
    this.manuallyDisconnected = true;
    this.clearRetryTimer();
    this.retryAttempt = 0;
    if (this.device?.gatt.connected) {
      this.device.gatt.disconnect();
    }
    this.server = null;
    this.characteristic = null;
    this.emit();
  }

  private formatLine(left: string, right: string): string {
    const LINE_WIDTH = 32;
    let l = String(left || '');
    const r = String(right || '');
    if (l.length + r.length >= LINE_WIDTH) {
      l = l.substring(0, Math.max(0, LINE_WIDTH - r.length - 1));
    }
    const spaces = Math.max(1, LINE_WIDTH - l.length - r.length);
    return l + ' '.repeat(spaces) + r;
  }

  private async imageToEscPos(imgUrl: string, maxWidth = 180): Promise<number[] | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let targetWidth = Math.min(img.width, maxWidth);
        targetWidth = Math.ceil(targetWidth / 8) * 8;
        const scale = targetWidth / img.width;
        const targetHeight = Math.round(img.height * scale);

        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const widthBytes = canvas.width / 8;

        const out: number[] = [
          0x1d,
          0x76,
          0x30,
          0,
          widthBytes & 0xff,
          (widthBytes >> 8) & 0xff,
          canvas.height & 0xff,
          (canvas.height >> 8) & 0xff,
        ];

        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x += 8) {
            let byte = 0;
            for (let b = 0; b < 8; b++) {
              const i = (y * canvas.width + (x + b)) * 4;
              const luminance = 0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2];
              if (imgData[i + 3] > 128 && luminance < 128) {
                byte |= 1 << (7 - b);
              }
            }
            out.push(byte);
          }
        }
        resolve(out);
      };
      img.onerror = () => resolve(null);
      img.src = imgUrl;
    });
  }

  async printReceipt(
    data: ReceiptPayload,
    onProgress?: (percent: number) => void
  ): Promise<{ success: boolean; error?: string }> {
    if (!this.characteristic) {
      return { success: false, error: 'Printer Bluetooth belum terhubung.' };
    }
    if (this.isPrinting) {
      return { success: false, error: 'Printer sedang mencetak struk lain.' };
    }

    this.isPrinting = true;
    try {
      const encoder = new TextEncoder();
      const buffer: number[] = [];
      const add = (val: string | number[]) => {
        if (typeof val === 'string') {
          buffer.push(...encoder.encode(val));
        } else {
          buffer.push(...val);
        }
      };

      const ESC = 0x1b;
      const GS = 0x1d;
      const INIT = [ESC, 0x40];
      const ALIGN_LEFT = [ESC, 0x61, 0x00];
      const ALIGN_CENTER = [ESC, 0x61, 0x01];
      const BOLD_ON = [ESC, 0x45, 1];
      const BOLD_OFF = [ESC, 0x45, 0];
      const DOUBLE_H = [GS, 0x21, 0x01];
      const DOUBLE_HW = [GS, 0x21, 0x11];
      const NORMAL = [GS, 0x21, 0x00];

      const DASH = '--------------------------------\n';
      const EQUAL = '================================\n';
      const DOT = '................................\n';
      const fmt = (n: number | null | undefined) =>
        new Intl.NumberFormat('id-ID').format(Math.round(Number(n ?? 0)));

      add(INIT);
      add(ALIGN_CENTER);

      const logoBytes = data.logo_url ? await this.imageToEscPos(data.logo_url, 180) : null;
      if (logoBytes?.length) {
        add(logoBytes);
      } else {
        add(BOLD_ON);
        add(DOUBLE_HW);
        add('GLAEZE\n');
        add(NORMAL);
        add(BOLD_OFF);
      }
      add(BOLD_ON);
      add(`${data.branch?.receipt_header || data.receipt_header || 'Street Smash Burger'}\n`);
      add(BOLD_OFF);
      add(`${data.branch?.name || data.branch_name || 'GLAEZE Burger'}\n`);
      if (data.branch?.city || data.branch_city) {
        add(`${data.branch?.city || data.branch_city}\n`);
      }
      add(EQUAL);

      add(ALIGN_LEFT);
      add(`${this.formatLine('No.', data.invoice_number || '-')}\n`);
      add(`${this.formatLine('Tgl', data.created_at || '-')}\n`);
      add(`${this.formatLine('Kasir', (data.cashier || 'Kasir').substring(0, 20))}\n`);
      if (data.customer_name) {
        add(`${this.formatLine('Nama', data.customer_name.substring(0, 20))}\n`);
      }
      add(`${this.formatLine('Bayar', data.payment_method || 'Cash')}\n`);
      add(DASH);

      for (const item of data.items) {
        add(BOLD_ON);
        const name = item.product_name || 'Menu';
        add(name.length > 32 ? `${name.slice(0, 32)}\n${name.slice(32, 64)}\n` : `${name}\n`);
        add(BOLD_OFF);

        for (const v of item.variations || []) {
          const sign = v.price_modifier < 0 ? '-' : '+';
          const priceStr = v.price_modifier !== 0 ? `${v.price_modifier > 0 ? '+' : ''}${fmt(v.price_modifier)}` : '';
          add(`${this.formatLine(`  ${sign} ${v.option}`, priceStr)}\n`);
        }
        for (const a of item.addons || []) {
          const qtyPrefix = a.quantity > 1 ? `${a.quantity}x ` : '';
          const priceStr = a.price > 0 ? `+${fmt(a.price * a.quantity)}` : '';
          add(`${this.formatLine(`  * ${qtyPrefix}${a.name}`, priceStr)}\n`);
        }
        if (item.notes) {
          add(`  Catatan: ${item.notes.slice(0, 21)}\n`);
        }
        add(`${this.formatLine(`  ${item.quantity}x ${fmt(item.price)}`, fmt(item.subtotal))}\n`);
      }

      add(DASH);
      add(`${this.formatLine('Subtotal', fmt(data.subtotal))}\n`);
      if (data.discount_amount > 0) {
        add(`${this.formatLine('Diskon', `-${fmt(data.discount_amount)}`)}\n`);
      }
      if (data.voucher_discount_amount > 0) {
        add(`${this.formatLine(`Voucher ${data.voucher_code || ''}`.trim().slice(0, 20), `-${fmt(data.voucher_discount_amount)}`)}\n`);
      }
      if (data.tax_amount > 0) {
        const taxLabel = data.tax_rate > 0 ? `PB1 (${data.tax_rate}%)` : 'PB1';
        add(`${this.formatLine(taxLabel, fmt(data.tax_amount))}\n`);
      }

      add(EQUAL);
      add(BOLD_ON);
      add(DOUBLE_H);
      add(`${this.formatLine('TOTAL', `Rp${fmt(data.total_amount)}`)}\n`);
      add(NORMAL);
      add(BOLD_OFF);
      add(EQUAL);

      if (data.payment_method.toUpperCase() === 'CASH') {
        add(`${this.formatLine('Tunai', fmt(data.cash_received))}\n`);
        add(`${this.formatLine('Kembali', fmt(data.change_amount))}\n`);
      } else {
        const qrisLabel = data.payment_status === 'Paid' ? 'LUNAS (QRIS)' : 'MENUNGGU BAYAR';
        add(`${this.formatLine('Status', qrisLabel)}\n`);
      }

      add(ALIGN_CENTER);
      add(DOT);
      add(`${data.branch?.receipt_footer || data.receipt_footer || 'Terima kasih!'}\n`);
      const ig = data.branch?.receipt_instagram || data.receipt_instagram || '@glaezeburger';
      const tt = data.branch?.receipt_tiktok || data.receipt_tiktok || '@glaezeburger';
      add(ig === tt ? `IG & TikTok: ${ig}\n` : `IG: ${ig}\nTikTok: ${tt}\n`);
      add(EQUAL);
      add('\n');
      add(INIT);
      add('\n\n');

      const dataBytes = new Uint8Array(buffer);
      const CHUNK = 128;
      for (let i = 0; i < dataBytes.length; i += CHUNK) {
        const slice = dataBytes.slice(i, i + CHUNK);
        await this.characteristic.writeValue(slice);
        onProgress?.(Math.round(((i + slice.length) / dataBytes.length) * 100));
        await new Promise((r) => setTimeout(r, 40));
      }

      return { success: true };
    } catch (error) {
      try {
        await this.characteristic.writeValue(new Uint8Array([0x1b, 0x40]));
      } catch {
        // ignore reset error
      }
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal mencetak struk.',
      };
    } finally {
      this.isPrinting = false;
    }
  }
}

export const printerService = new ThermalPrinterService();
