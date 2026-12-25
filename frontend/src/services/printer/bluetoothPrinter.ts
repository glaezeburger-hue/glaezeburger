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

  private formatLine(left: string, right: string, lineWidth = 32): string {
    let l = String(left || '');
    const r = String(right || '');
    if (l.length + r.length >= lineWidth) {
      l = l.substring(0, Math.max(0, lineWidth - r.length - 1));
    }
    const spaces = Math.max(1, lineWidth - l.length - r.length);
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

      const opts = {
        showLogo: data.receipt_options?.show_logo ?? true,
        showNotes: data.receipt_options?.show_notes ?? true,
        showSocial: data.receipt_options?.show_social ?? true,
        showCashier: data.receipt_options?.show_cashier ?? true,
        paperWidth: data.receipt_options?.paper_width ?? '58mm',
        copies: Math.max(1, Math.min(3, data.receipt_options?.copies ?? 1)),
      };
      const lineWidth = opts.paperWidth === '80mm' ? 48 : 32;

      const DASH = `${'-'.repeat(lineWidth)}\n`;
      const EQUAL = `${'='.repeat(lineWidth)}\n`;
      const DOT = `${'.'.repeat(lineWidth)}\n`;
      const fmt = (n: number | null | undefined) =>
        new Intl.NumberFormat('id-ID').format(Math.round(Number(n ?? 0)));

      const buildSingleCopy = async (copyIndex: number) => {
        add(INIT);
        add(ALIGN_CENTER);

        const logoBytes = opts.showLogo && data.logo_url ? await this.imageToEscPos(data.logo_url, opts.paperWidth === '80mm' ? 240 : 180) : null;
        if (logoBytes?.length) {
          add(logoBytes);
        } else {
          add(BOLD_ON);
          add(DOUBLE_HW);
          add(`${(data.brand_name || 'GLAEZE').toUpperCase().slice(0, 16)}\n`);
          add(NORMAL);
          add(BOLD_OFF);
        }
        add(BOLD_ON);
        add(`${data.branch?.receipt_header || data.receipt_header || 'Street Smash Burger'}\n`);
        add(BOLD_OFF);
        add(`${data.branch?.name || data.branch_name || 'GLAEZE Burger'}\n`);
        if (data.branch?.address || data.branch_address) {
          add(`${data.branch?.address || data.branch_address}\n`);
        }
        if (data.branch?.city || data.branch_city) {
          add(`${data.branch?.city || data.branch_city}\n`);
        }
        if (data.branch?.phone) {
          add(`Tel: ${data.branch.phone}\n`);
        }
        if (opts.copies > 1) {
          add(copyIndex === 0 ? '[ SALINAN PELANGGAN ]\n' : `[ SALINAN #${copyIndex + 1} ]\n`);
        }
        add(EQUAL);

        add(ALIGN_LEFT);
        add(`${this.formatLine('No.', data.invoice_number || '-', lineWidth)}\n`);
        add(`${this.formatLine('Tgl', data.created_at || '-', lineWidth)}\n`);
        if (opts.showCashier) {
          add(`${this.formatLine('Kasir', (data.cashier || 'Kasir').substring(0, 20), lineWidth)}\n`);
        }
        if (data.customer_name) {
          add(`${this.formatLine('Nama', data.customer_name.substring(0, 20), lineWidth)}\n`);
        }
        add(`${this.formatLine('Bayar', data.payment_method || 'Cash', lineWidth)}\n`);
        add(DASH);

        for (const item of data.items) {
          add(BOLD_ON);
          const name = item.product_name || 'Menu';
          add(name.length > lineWidth ? `${name.slice(0, lineWidth)}\n${name.slice(lineWidth, lineWidth * 2)}\n` : `${name}\n`);
          add(BOLD_OFF);

          for (const v of item.variations || []) {
            const sign = v.price_modifier < 0 ? '-' : '+';
            const priceStr = v.price_modifier !== 0 ? `${v.price_modifier > 0 ? '+' : ''}${fmt(v.price_modifier)}` : '';
            add(`${this.formatLine(`  ${sign} ${v.option}`, priceStr, lineWidth)}\n`);
          }
          for (const a of item.addons || []) {
            const qtyPrefix = a.quantity > 1 ? `${a.quantity}x ` : '';
            const priceStr = a.price > 0 ? `+${fmt(a.price * a.quantity)}` : '';
            add(`${this.formatLine(`  * ${qtyPrefix}${a.name}`, priceStr, lineWidth)}\n`);
          }
          if (opts.showNotes && item.notes) {
            add(`  Catatan: ${item.notes.slice(0, lineWidth - 11)}\n`);
          }
          add(`${this.formatLine(`  ${item.quantity}x ${fmt(item.price)}`, fmt(item.subtotal), lineWidth)}\n`);
        }

        add(DASH);
        add(`${this.formatLine('Subtotal', fmt(data.subtotal), lineWidth)}\n`);
        if (data.discount_amount > 0) {
          add(`${this.formatLine('Diskon', `-${fmt(data.discount_amount)}`, lineWidth)}\n`);
        }
        if (data.voucher_discount_amount > 0) {
          add(`${this.formatLine(`Voucher ${data.voucher_code || ''}`.trim().slice(0, 20), `-${fmt(data.voucher_discount_amount)}`, lineWidth)}\n`);
        }
        if (data.tax_amount > 0) {
          const taxLabel = data.tax_rate > 0 ? `PB1 (${data.tax_rate}%)` : 'PB1';
          add(`${this.formatLine(taxLabel, fmt(data.tax_amount), lineWidth)}\n`);
        }

        add(EQUAL);
        add(BOLD_ON);
        add(DOUBLE_H);
        add(`${this.formatLine('TOTAL', `Rp${fmt(data.total_amount)}`, lineWidth)}\n`);
        add(NORMAL);
        add(BOLD_OFF);
        add(EQUAL);

        if (data.payment_method.toUpperCase() === 'CASH') {
          add(`${this.formatLine('Tunai', fmt(data.cash_received), lineWidth)}\n`);
          add(`${this.formatLine('Kembali', fmt(data.change_amount), lineWidth)}\n`);
        } else {
          const qrisLabel =
            data.payment_status === 'Paid'
              ? 'LUNAS (QRIS)'
              : data.payment_status === 'Voided'
              ? 'DIBATALKAN (VOID)'
              : data.payment_status === 'Expired'
              ? 'KEDALUWARSA'
              : 'MENUNGGU BAYAR';
          add(`${this.formatLine('Status', qrisLabel, lineWidth)}\n`);
        }

        add(ALIGN_CENTER);
        add(DOT);
        add(`${data.branch?.receipt_footer || data.receipt_footer || 'Terima kasih!'}\n`);
        if (opts.showSocial) {
          const ig = data.branch?.receipt_instagram || data.receipt_instagram || '@glaezeburger';
          const tt = data.branch?.receipt_tiktok || data.receipt_tiktok || '@glaezeburger';
          add(ig === tt ? `IG & TikTok: ${ig}\n` : `IG: ${ig}\nTikTok: ${tt}\n`);
        }
        add(EQUAL);
        add('\n');
        add(INIT);
        add('\n\n');
      };

      for (let c = 0; c < opts.copies; c++) {
        await buildSingleCopy(c);
      }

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
  async printTestPage(info?: {
    brandName?: string;
    branchName?: string;
    paperWidth?: '58mm' | '80mm';
  }): Promise<{ success: boolean; error?: string }> {
    const sampleReceipt: ReceiptPayload = {
      id: 0,
      invoice_number: 'TEST-PRINT-001',
      customer_name: 'Pelanggan Uji',
      created_at: new Date().toLocaleString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jakarta',
      }),
      created_at_iso: new Date().toISOString(),
      cashier: 'Tes Koneksi',
      order_channel: 'takeaway',
      subtotal: 25000,
      discount_amount: 0,
      voucher_code: null,
      voucher_discount_amount: 0,
      net_sales: 25000,
      tax_rate: 0,
      tax_amount: 0,
      total_amount: 25000,
      payment_method: 'Cash',
      payment_status: 'Paid',
      payment_provider: 'cash',
      payment_reference: null,
      cash_received: 50000,
      change_amount: 25000,
      brand_name: info?.brandName || 'GLÆZE Burger',
      logo_url: '',
      receipt_options: {
        show_logo: false,
        show_notes: true,
        show_social: true,
        show_cashier: true,
        paper_width: info?.paperWidth || '58mm',
        copies: 1,
        auto_print: false,
      },
      branch: {
        id: 0,
        name: info?.branchName || 'Tes Printer',
        code: 'TST',
        receipt_header: 'TES CETAK PRINTER',
        receipt_footer: 'Koneksi Bluetooth Normal!',
        receipt_instagram: '@glaezeburger',
        receipt_tiktok: '@glaezeburger',
      },
      branch_name: info?.branchName || 'Tes Printer',
      branch_address: '',
      branch_city: '',
      receipt_header: 'TES CETAK PRINTER',
      receipt_footer: 'Koneksi Bluetooth Normal!',
      receipt_instagram: '@glaezeburger',
      receipt_tiktok: '@glaezeburger',
      items: [
        {
          product_name: 'THE ORIGINAL GLAEZE',
          quantity: 1,
          price: 25000,
          cost_price: 0,
          subtotal: 25000,
          notes: 'Tes karakter & garis',
          variations: [],
          addons: [],
        },
      ],
    };

    return this.printReceipt(sampleReceipt);
  }
}

export const printerService = new ThermalPrinterService();
