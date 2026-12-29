import { useState } from "react";
import { Label } from "@components/ui/label";
import { Button } from "@components/ui/button";
import { Switch } from "@components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@components/ui/select";
import { CreditCard, Banknote, ArrowRightLeft, Zap, Shield, Volume2, Music, Speaker, ScanBarcode, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { useSettings } from "../hooks/use-settings";
import { useDebouncedCallback } from "../hooks/use-debounced-callback";
import { WidgetHeader } from "@renderer/shared/components/widget-header";
import { Skeleton } from "@components/ui/skeleton";
import { initAudioContext, POSSounds } from "@renderer/features/pos/utils/sounds";

export function POSSettings() {
  const { settings, isLoading, updateSettings } = useSettings();

  // Controles gobernados por la caché de ajustes: updateSettings
  // aplica el cambio optimista al instante, así que no hace falta
  // estado local ni sincronizarlo desde un effect.
  const quickSaleEnabled = Boolean(settings?.quick_sale_enabled);
  const autoSaleEnabled = Boolean(settings?.auto_sale_enabled);
  const saleMode: 'normal' | 'quick' | 'auto' = autoSaleEnabled
    ? 'auto'
    : quickSaleEnabled
      ? 'quick'
      : 'normal';
  const defaultPaymentMethod = (
    saleMode === 'auto'
      ? settings?.auto_sale_payment_method
      : settings?.quick_sale_payment_method
  ) as 'cash' | 'card' | 'transfer' | undefined;
  const activePaymentMethod = defaultPaymentMethod || 'transfer';
  const soundEnabled = Boolean(settings?.sound_enabled ?? true);
  const soundAddProduct = Boolean(settings?.sound_add_product ?? true);
  const soundSaleComplete = Boolean(settings?.sound_sale_complete ?? true);

  // El volumen sí necesita estado local mientras se arrastra el
  // control (el guardado va con debounce) y se re-sincroniza cuando
  // llegan ajustes nuevos: ajuste durante el render, no en un effect.
  // syncedSettings arranca vacío a propósito: así, al remontar con
  // la caché caliente, la primera render con datos sí sincroniza.
  const [soundVolume, setSoundVolume] = useState(0.5);
  const [syncedSettings, setSyncedSettings] = useState<typeof settings>();
  if (settings && settings !== syncedSettings) {
    setSyncedSettings(settings);
    setSoundVolume(settings.sound_volume ?? 0.5);
  }

  // Auto-guardado: cada control persiste al cambiar. El hook ya aplica
  // el cambio optimista en la caché, así que la UI responde al instante
  // y la escritura en DB va por detrás (con revert + toast si falla).
  const persist = (patch: Parameters<typeof updateSettings>[0]) => {
    void updateSettings(patch).then((result) => {
      if (!result.success) {
        toast.error("Error al guardar", { description: result.message });
      }
    });
  };

  // El volumen se guarda tras dejar de arrastrar el control.
  const debouncedSaveVolume = useDebouncedCallback((volume: number) => {
    persist({ sound_volume: volume });
  }, 400);

  const saleModes = [
    {
      id: 'normal' as const,
      label: 'Venta Normal',
      icon: ShoppingCart,
      desc: 'Agrega productos al carrito y abre el diálogo de pago al cobrar.',
    },
    {
      id: 'quick' as const,
      label: 'Venta Rápida',
      icon: Zap,
      desc: 'El botón del carrito pasa a "Completar Venta" y cobra directo sin abrir el diálogo (F2 para abrirlo).',
    },
    {
      id: 'auto' as const,
      label: 'Venta Automática al Escanear',
      icon: ScanBarcode,
      desc: 'Cada producto escaneado se vende automáticamente al instante sin pasar por el carrito.',
    },
  ];

  const handleSaleModeChange = (mode: 'normal' | 'quick' | 'auto') => {
    persist({
      quick_sale_enabled: mode === 'quick',
      auto_sale_enabled: mode === 'auto',
    });
  };
  const paymentMethods = [
    { id: 'transfer' as const, label: 'Transferencia', icon: ArrowRightLeft, desc: 'Procesa como pago por transferencia (recomendado para velocidad)' },
    { id: 'cash' as const, label: 'Efectivo (monto exacto)', icon: Banknote, desc: 'Asume que el cliente paga el monto exacto sin vuelto' },
    { id: 'card' as const, label: 'Tarjeta', icon: CreditCard, desc: 'Procesa como pago con tarjeta' },
  ];

  if (isLoading) {
    return (
      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="p-6 border-b border-border">
          <Skeleton className="h-5 w-56" />
        </div>
        <div className="p-6 space-y-6">
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-20 w-full" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-32 w-full" />
          </div>
          <div className="flex justify-end pt-1">
            <Skeleton className="h-9 w-36" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="p-6 border-b border-border">
        <WidgetHeader
          icon={Zap}
          title="Punto de Venta"
          subtitle="Configuración del comportamiento del carrito y ventas rápidas"
        />
      </div>
      <div className="p-6 space-y-6">
        {/* Forma de vender */}
        <div className="space-y-3 rounded-lg border border-border p-4 bg-muted/30">
          <div>
            <Label className="text-sm font-medium text-foreground">Forma de vender</Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              Elige cómo se comportan el carrito y el escáner de códigos de barras al registrar ventas.
            </p>
          </div>
          <div role="radiogroup" aria-label="Forma de vender" className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {saleModes.map((mode) => {
              const selected = saleMode === mode.id;
              const Icon = mode.icon;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSaleModeChange(mode.id)}
                  className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
                    selected
                      ? 'border-primary bg-primary/5 ring-1 ring-primary'
                      : 'border-border bg-card hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <Icon className={`h-4 w-4 shrink-0 ${selected ? 'text-primary' : 'text-muted-foreground'}`} strokeWidth={1.75} aria-hidden="true" />
                    <span>{mode.label}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                    {mode.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Método de pago por defecto (para Venta Rápida o Venta Automática) */}
        <div className="space-y-3 rounded-lg border border-border p-4" style={{ opacity: saleMode === 'normal' ? 0.5 : 1 }}>
          <Label htmlFor="direct-sale-payment-method" className="text-sm gap-1.5">
            <Shield className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Método de pago por defecto
            {saleMode === 'normal' && (
              <span className="text-xs text-muted-foreground">(aplica en Venta Rápida o Automática)</span>
            )}
          </Label>
          <Select
            value={activePaymentMethod}
            onValueChange={(value) => {
              const method = value as 'cash' | 'card' | 'transfer';
              persist({
                quick_sale_payment_method: method,
                auto_sale_payment_method: method,
              });
            }}
            disabled={saleMode === 'normal'}
          >
            <SelectTrigger id="direct-sale-payment-method" className="h-9 w-full max-w-xs" aria-describedby="direct-sale-method-hint">
              <SelectValue placeholder="Selecciona un método" />
            </SelectTrigger>
            <SelectContent>
              {paymentMethods.map((method) => (
                <SelectItem key={method.id} value={method.id}>
                  <method.icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{method.label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="direct-sale-method-hint" className="text-xs text-muted-foreground">
            {paymentMethods.find((m) => m.id === activePaymentMethod)?.desc}. El recibo se imprime automáticamente si está habilitado en Impresora.
          </p>
        </div>

        {/* Sonidos */}
        <div className="space-y-4 rounded-lg border border-border p-4 bg-muted/30">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Music className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
            Sonidos del POS
          </div>
          <p className="text-sm text-muted-foreground">
            Sonidos sintetizados (sin archivos externos) para confirmación de acciones.
          </p>

          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <Label htmlFor="sound-enabled" className="text-sm cursor-pointer">Sonidos activados</Label>
              <p className="text-xs text-muted-foreground mt-1">Activa/desactiva todos los sonidos del punto de venta</p>
            </div>
            <Switch
              id="sound-enabled"
              checked={soundEnabled}
              onCheckedChange={(checked) => persist({ sound_enabled: checked })}
            />
          </div>

          <div className="space-y-2" style={{ opacity: soundEnabled ? 1 : 0.5 }}>
            <Label htmlFor="sound-volume" className="text-sm gap-2 flex items-center">
              <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Volumen global
            </Label>
            <div className="flex items-center gap-3">
              <input
                id="sound-volume"
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={soundVolume}
                onChange={(e) => {
                  const volume = parseFloat(e.target.value);
                  setSoundVolume(volume);
                  debouncedSaveVolume(volume);
                }}
                disabled={!soundEnabled}
                className="flex-1 h-2 bg-muted rounded-lg appearance-none accent-primary"
                aria-label="Volumen de sonidos"
              />
              <span className="text-sm font-mono tabular-nums text-muted-foreground w-10 text-right">
                {Math.round(soundVolume * 100)}%
              </span>
            </div>
            <p className="text-xs text-muted-foreground">Ajusta el volumen de todos los sonidos del POS</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" style={{ opacity: soundEnabled ? 1 : 0.5 }}>
            <div className="space-y-2 rounded-lg border border-border p-3 bg-card">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-500/10">
                    <Speaker className="h-4 w-4 text-green-600 dark:text-green-400" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Agregar producto</p>
                    <p className="text-xs text-muted-foreground">Sonido al añadir item al carrito</p>
                  </div>
                </div>
                <Switch
                  id="sound-add-product"
                  checked={soundAddProduct}
                  onCheckedChange={(checked) => persist({ sound_add_product: checked })}
                  disabled={!soundEnabled}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  initAudioContext();
                  POSSounds.addProduct(soundVolume);
                }}
                disabled={!soundEnabled || !soundAddProduct}
                className="w-full justify-start gap-2"
              >
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Probar sonido
              </Button>
            </div>

            <div className="space-y-2 rounded-lg border border-border p-3 bg-card">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/10">
                    <Music className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Completar venta</p>
                    <p className="text-xs text-muted-foreground">Acorde de confirmación al vender</p>
                  </div>
                </div>
                <Switch
                  id="sound-sale-complete"
                  checked={soundSaleComplete}
                  onCheckedChange={(checked) => persist({ sound_sale_complete: checked })}
                  disabled={!soundEnabled}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  initAudioContext();
                  POSSounds.saleComplete(soundVolume);
                }}
                disabled={!soundEnabled || !soundSaleComplete}
                className="w-full justify-start gap-2"
              >
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Probar sonido
              </Button>
            </div>
          </div>
        </div>

        <p className="text-xs text-muted-foreground pt-1">
          Los cambios se guardan automáticamente.
        </p>
      </div>
    </div>
  );
}