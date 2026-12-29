import { useState, useCallback, useRef, useEffect } from 'react';
import { Product, PaymentMethod, Customer } from "@shared/types/models";
import { CartItemType } from "../components/cart-item";
import { toast } from "sonner";
import { round2 } from "@shared/money";
import { formatQtyWithUnit, isValidQuantity, qtyLte, round3, unitDef } from "@shared/units";
import { useShift } from "./use-shift";

/** Datos del comprobante fiscal (e-CF) solicitados al cobrar. */
export interface FiscalData {
  /** e-CF: 32 Factura de Consumo Electrónica · 31 Factura de Crédito Fiscal Electrónica. */
  ncfType: '31' | '32';
  customerRnc?: string;
  customerName?: string;
}

/** A parked ("on hold") ticket — mature-POS feature to serve another customer mid-sale. */
export interface ParkedSale {
  id: string;
  createdAt: number;
  cart: CartItemType[];
  discountAmount: number;
  customer: Customer | null;
}

const PARKED_KEY = "venilu_parked_sales";

function readParkedSales(): ParkedSale[] {
  try {
    const raw = window.localStorage.getItem(PARKED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useCart() {
  const [cart, setCart] = useState<CartItemType[]>([]);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const { activeShift, addSaleToShift, fetchActiveShift } = useShift();

  // Ref mirror of the cart so addToCart/updateQuantity can be IDENTITY-STABLE
  // (empty deps) — this lets memoized product cards skip re-renders while the
  // stock checks still read fresh state.
  const cartRef = useRef(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  /**
   * Agrega un producto al carrito. Devuelve `true` si se agregó o incrementó;
   * `false` si no (p. ej. sin más stock — ya muestra el toast de error).
   */
  const addToCart = useCallback((product: Product): boolean => {
    // Stock check uses the product's own snapshot — with server-side pagination
    // the full catalog is no longer guaranteed to be in memory.
    // Clic = 1 unidad, o el paso natural de la medida (0.5 libra, 0.5 kilo…).
    const step = unitDef(product.unit).step;
    const existing = cartRef.current.find((item) => item.id === product.id);
    const currentQty = existing?.quantity ?? 0;

    if (!qtyLte(round3(currentQty + step), product.stock)) {
      toast.error("Sin stock suficiente", {
        description: `Solo quedan ${formatQtyWithUnit(product.stock, product.unit)} de ${product.name}.`,
      });
      return false;
    }

    setCart((prev) => {
      const found = prev.find((item) => item.id === product.id);
      if (found) {
        if (!qtyLte(round3(found.quantity + step), product.stock)) return prev;
        return prev.map((item) =>
          item.id === product.id
            ? { ...item, quantity: round3(item.quantity + step) }
            : item
        );
      }
      return [...prev, { ...product, quantity: step, category: product.category || null }];
    });
    return true;
  }, []);

  const updateQuantity = useCallback((id: string, delta: number) => {
    const item = cartRef.current.find((i) => i.id === id);
    if (!item) return;

    const newQuantity = Math.max(0, round3(item.quantity + delta));
    if (!qtyLte(newQuantity, item.stock)) {
      toast.error("Sin stock suficiente", {
        description: `Solo quedan ${formatQtyWithUnit(item.stock, item.unit)} de ${item.name}.`,
      });
      return;
    }

    setCart((prev) =>
      prev
        .map((i) => (i.id === id ? { ...i, quantity: newQuantity } : i))
        .filter((i) => i.quantity > 0)
    );
  }, []);

  /**
   * Fija la cantidad escrita a mano en el carrito (0.75 lb, 1.5 kg…).
   * Devuelve true si se aplicó; false = cantidad inválida o sin stock
   * (se muestra un toast y el carrito queda intacto).
   */
  const setQuantity = useCallback((id: string, qty: number): boolean => {
    const item = cartRef.current.find((i) => i.id === id);
    if (!item) return false;

    const newQuantity = round3(qty);
    if (!isValidQuantity(newQuantity, item.unit)) {
      toast.error("Cantidad inválida", {
        description: `Escribe un número mayor que 0${
          unitDef(item.unit).integerOnly ? " sin decimales" : " con hasta 3 decimales"
        }.`,
      });
      return false;
    }
    if (!qtyLte(newQuantity, item.stock)) {
      toast.error("Sin stock suficiente", {
        description: `Solo quedan ${formatQtyWithUnit(item.stock, item.unit)} de ${item.name}.`,
      });
      return false;
    }

    setCart((prev) =>
      prev
        .map((i) => (i.id === id ? { ...i, quantity: newQuantity } : i))
        .filter((i) => i.quantity > 0)
    );
    return true;
  }, []);

  const removeFromCart = useCallback((id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setDiscountAmount(0);
    setSelectedCustomer(null);
  }, []);

  // ─── Parked (on hold) sales ────────────────────────────────────────────────

  const [parkedSales, setParkedSales] = useState<ParkedSale[]>(readParkedSales);

  const persistParked = useCallback((list: ParkedSale[]) => {
    setParkedSales(list);
    try {
      window.localStorage.setItem(PARKED_KEY, JSON.stringify(list));
    } catch {
      /* best-effort persistence */
    }
  }, []);

  /** Parks the current ticket (cart + discount + customer) and clears the cart. */
  const parkSale = useCallback(() => {
    const current = cartRef.current;
    if (current.length === 0) return;

    const entry: ParkedSale = {
      id: Math.random().toString(36).slice(2, 8).toUpperCase(),
      createdAt: Date.now(),
      cart: current,
      discountAmount,
      customer: selectedCustomer,
    };
    persistParked([entry, ...parkedSales]);
    clearCart();
    toast.success("Venta puesta en espera", {
      description: `Ticket ${entry.id} — reanúdalo cuando quieras.`,
    });
  }, [discountAmount, selectedCustomer, parkedSales, persistParked, clearCart]);

  /** Restores a parked ticket into the cart (requires the current cart to be empty). */
  const resumeParkedSale = useCallback((id: string) => {
    if (cartRef.current.length > 0) {
      toast.error("Carrito ocupado", {
        description: "Cobra, vacía o pon en espera la venta actual antes de reanudar otra.",
      });
      return;
    }
    const entry = parkedSales.find((p) => p.id === id);
    if (!entry) return;

    setCart(entry.cart);
    setDiscountAmount(entry.discountAmount);
    setSelectedCustomer(entry.customer);
    persistParked(parkedSales.filter((p) => p.id !== id));
    toast.success(`Ticket ${entry.id} reanudado`);
  }, [parkedSales, persistParked]);

  const removeParkedSale = useCallback((id: string) => {
    persistParked(parkedSales.filter((p) => p.id !== id));
  }, [parkedSales, persistParked]);

  const invokeProcessSale = useCallback(
    async (
      saleData: Record<string, any>,
      saleItems: Array<{ product_id: string; quantity: number }>,
      paymentMethod: PaymentMethod,
      totalAmount: number,
      onSuccess: () => void,
      shouldClearCart: boolean
    ): Promise<{ success: boolean; saleId?: string; ncf?: string; message?: string }> => {
      try {
        const result = (await window.ipcRenderer.invoke("process-sale", { saleData, saleItems })) as {
          success: boolean;
          saleId?: string;
          ncf?: string;
          message?: string;
        };

        if (result.success) {
          const isCredit = paymentMethod === 'credit';
          addSaleToShift({
            total_amount: totalAmount,
            payment_method: paymentMethod,
            status: isCredit ? 'credit' : 'paid',
          });
          if (shouldClearCart) clearCart();
          onSuccess();
          return { success: true, saleId: result.saleId, ncf: result.ncf };
        }

        // Stale shift (e.g. after a backup restore replaced the DB): re-sync
        // so the POS shows the real state instead of a ghost open shift.
        if (result.message?.includes("Shift is not open") || result.message?.includes("turno no pertenece")) {
          toast.error("El turno ya no es válido", {
            description: "Se actualizó el estado de la caja. Abre un turno para continuar.",
          });
          void fetchActiveShift();
          return { success: false, message: result.message };
        }
        toast.error("Error al procesar venta", { description: result.message });
        return { success: false, message: result.message };
      } catch (error: any) {
        console.error("Error processing sale:", error);
        toast.error("Error inesperado", {
          description: "Ocurrió un error al intentar procesar la venta.",
        });
        return { success: false, message: error.message || "Ocurrió un error inesperado." };
      }
    },
    [addSaleToShift, clearCart, fetchActiveShift]
  );

  const handleProcessSale = useCallback(
    async (
      paymentMethod: PaymentMethod,
      amountPaid: number,
      changeGiven: number,
      onSuccess: () => void,
      fiscal?: FiscalData
    ): Promise<{ success: boolean; saleId?: string; ncf?: string; message?: string }> => {
      if (!activeShift) {
        toast.error("No hay turno activo", {
          description: "No se puede procesar la venta porque no hay un turno abierto.",
        });
        return { success: false, message: "No active shift." };
      }

      if (paymentMethod === 'credit' && !selectedCustomer) {
        toast.error("Cliente requerido", {
          description: "Selecciona un cliente para ventas a crédito.",
        });
        return { success: false, message: "Se requiere un cliente para ventas a crédito." };
      }

      const subtotal = round2(cart.reduce((sum, item) => sum + item.sale_price * item.quantity, 0));
      const totalAmount = round2(Math.max(0, subtotal - discountAmount));

      const saleItems = cart.map((item) => ({
        product_id: item.id,
        quantity: item.quantity,
      }));

      // The server recomputes all totals and attributes the sale to the session
      // user — we only send the operational fields.
      const saleData: Record<string, any> = {
        shift_id: activeShift.id,
        discount_amount: round2(discountAmount),
        payment_method: paymentMethod,
        amount_paid: round2(amountPaid),
        change_given: round2(changeGiven),
      };

      if (selectedCustomer) {
        saleData.customer_id = selectedCustomer.id;
      }

      if (fiscal) {
        saleData.fiscal = fiscal;
      }

      return invokeProcessSale(saleData, saleItems, paymentMethod, totalAmount, onSuccess, true);
    },
    [activeShift, cart, discountAmount, selectedCustomer, invokeProcessSale]
  );

  /** Venta automática directa de un producto escaneado sin pasar por el carrito. */
  const processDirectSale = useCallback(
    async (
      product: Product,
      paymentMethod: PaymentMethod,
      onSuccess: () => void
    ): Promise<{ success: boolean; saleId?: string; ncf?: string; message?: string }> => {
      if (!activeShift) {
        toast.error("No hay turno activo", {
          description: "No se puede procesar la venta porque no hay un turno abierto.",
        });
        return { success: false, message: "No active shift." };
      }

      const step = unitDef(product.unit).step;
      if (!qtyLte(step, product.stock)) {
        toast.error("Sin stock suficiente", {
          description: `Solo quedan ${formatQtyWithUnit(product.stock, product.unit)} de ${product.name}.`,
        });
        return { success: false, message: "Sin stock suficiente." };
      }

      const totalAmount = round2(product.sale_price * step);
      const saleData = {
        shift_id: activeShift.id,
        discount_amount: 0,
        payment_method: paymentMethod,
        amount_paid: totalAmount,
        change_given: 0,
      };
      const saleItems = [{ product_id: product.id, quantity: step }];

      return invokeProcessSale(saleData, saleItems, paymentMethod, totalAmount, onSuccess, false);
    },
    [activeShift, invokeProcessSale]
  );

  return {
    cart,
    addToCart,
    updateQuantity,
    setQuantity,
    removeFromCart,
    clearCart,
    handleProcessSale,
    processDirectSale,
    discountAmount,
    setDiscountAmount,
    selectedCustomer,
    setSelectedCustomer,
    parkedSales,
    parkSale,
    resumeParkedSale,
    removeParkedSale,
  };
}
