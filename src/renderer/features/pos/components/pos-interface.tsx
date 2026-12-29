import { useState, useMemo, useRef, useCallback, useEffect } from "react";
import { toast } from "sonner";
import { ProductGrid } from "./product-grid";
import Cart from "./cart";
import { SalesHistory } from "./sales-history";
import { OpenShiftDialog } from "./open-shift-dialog";
import { NoShiftPrompt } from "./no-shift-prompt";
import { AddExpenseDialog } from "./add-expense-dialog";
import { AddCapitalDialog } from "./add-capital-dialog";
import { ViewExpensesDialog } from "./view-expenses-dialog";
import { useCart, type FiscalData } from "../hooks/use-cart";
import { usePOSProducts } from "../hooks/use-pos-products";
import { useShift } from "../hooks/use-shift";
import { useBarcodeScanner } from "../hooks/use-barcode-scanner";
import { useCategories } from "@renderer/features/settings";
import { PaymentMethod, Product } from "@shared/types/models";
import { useSettings } from "@renderer/features/settings";
import { initAudioContext, POSSounds, playSound } from "../utils/sounds";
import { notifyQuickSaleSuccess } from "../utils/sale-notifications";
import { printTicket } from "../utils/print-ticket";

const AUTO_SALE_PRINT_DELAY_MS = 3000;

export function POSInterface() {
  const [showSalesHistory, setShowSalesHistory] = useState(false);
  const [showOpenShiftDialog, setShowOpenShiftDialog] = useState(false);
  const [showAddExpenseDialog, setShowAddExpenseDialog] = useState(false);
  const [showAddCapitalDialog, setShowAddCapitalDialog] = useState(false);
  const [showViewExpensesDialog, setShowViewExpensesDialog] = useState(false);
  // Lifted here so the F2/F4 keyboard shortcuts can drive them
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [parkedDialogOpen, setParkedDialogOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Server-driven catalog: search + category filtering run in the DATABASE,
  // so the POS sees the whole inventory, not just the first page.
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");

  const { activeShift } = useShift();
  const { categories } = useCategories();
  const { products, pagination, isLoading, loadMore, refresh } = usePOSProducts(search, categoryId);
  const { settings } = useSettings();
  const {
    cart, addToCart, updateQuantity, setQuantity, removeFromCart, clearCart,
    handleProcessSale, processDirectSale, discountAmount, setDiscountAmount,
    selectedCustomer, setSelectedCustomer,
    parkedSales, parkSale, resumeParkedSale, removeParkedSale,
  } = useCart();

  // Wrap addToCart to play sound when product is added
  const addToCartWithSound = useCallback((product: Product) => {
    const added = addToCart(product);
    if (added) {
      initAudioContext();
      playSound(POSSounds.addProduct, settings, 'addProduct');
      // Also play scan sound for barcode scanner
      playSound(POSSounds.scan, settings, 'addProduct');
    }
    return added;
  }, [addToCart, settings]);

  const categoryOptions = useMemo(
    () => [{ id: "all", name: "Todas" }, ...categories.map((c) => ({ id: c.id.toString(), name: c.name }))],
    [categories]
  );

  // A scanner types into the focused search input AND fires the global hook —
  // both paths land here, so one code within 500ms adds exactly once.
  const lastLookupRef = useRef<{ code: string; time: number }>({ code: "", time: 0 });

  const handleCodeLookup = useCallback(async (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;

    const now = Date.now();
    if (lastLookupRef.current.code === trimmed && now - lastLookupRef.current.time < 500) return;
    lastLookupRef.current = { code: trimmed, time: now };

    if (!activeShift) {
      toast.error("No hay turno activo", { description: "Abre un turno antes de escanear productos." });
      return;
    }

    try {
      // Exact barcode/SKU lookup in the DB — works for the entire catalog
      const result = await window.ipcRenderer.invoke("get-product-by-code", trimmed) as {
        success: boolean;
        data?: Product;
        message?: string;
      };

      if (result.success && result.data) {
        if (settings?.auto_sale_enabled) {
          const autoMethod = (settings.auto_sale_payment_method as PaymentMethod) || 'transfer';
          const saleResult = await processDirectSale(result.data, autoMethod, refresh);
          if (saleResult.success) {
            initAudioContext();
            playSound(POSSounds.saleComplete, settings, 'saleComplete');
            if (autoMethod === 'cash') {
              playSound(POSSounds.cashRegister, settings, 'saleComplete');
            }
            notifyQuickSaleSuccess(saleResult, autoMethod);
            if (settings.auto_print_receipt && saleResult.saleId) {
              const saleId = saleResult.saleId;
              setTimeout(() => {
                void printTicket(saleId);
              }, AUTO_SALE_PRINT_DELAY_MS);
            }
          }
          setSearch(trimmed);
        } else {
          const added = addToCartWithSound(result.data);
          if (added) {
            toast.success("Producto escaneado", { description: `${result.data.name} agregado al carrito.` });
          }
          // Igual que en Inventario: el código escaneado queda en el buscador y
          // la grilla muestra el producto. Si ya no había más stock, addToCart ya
          // notificó el error — aquí no se duplica el éxito.
          setSearch(trimmed);
        }
      } else {
        toast.error("Producto no encontrado", { description: `Ningún producto con el código ${trimmed}.` });
      }
    } catch {
      toast.error("Error al buscar el producto");
    }
  }, [activeShift, addToCartWithSound, processDirectSale, refresh, settings]);

  useBarcodeScanner({ onScan: handleCodeLookup });

  // ── Cashier keyboard shortcuts ──────────────────────────────────────────────
  // F1 focus search · F2 charge · F3 park sale · F4 on-hold tickets.
  // Muted while any POS dialog is open or the sales history covers the screen.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!["F1", "F2", "F3", "F4"].includes(e.key)) return;
      if (!activeShift || showSalesHistory) return;
      if (paymentDialogOpen || parkedDialogOpen || showAddExpenseDialog || showAddCapitalDialog || showViewExpensesDialog || showOpenShiftDialog) return;
      e.preventDefault();

      switch (e.key) {
        case "F1":
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          break;
        case "F2":
          if (cart.length > 0) setPaymentDialogOpen(true);
          break;
        case "F3":
          if (cart.length > 0) parkSale();
          break;
        case "F4":
          setParkedDialogOpen(true);
          break;
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [
    activeShift, showSalesHistory, cart.length, parkSale,
    paymentDialogOpen, parkedDialogOpen, showAddExpenseDialog, showAddCapitalDialog, showViewExpensesDialog, showOpenShiftDialog,
  ]);

  return (
    <>
      {/* h-full: con pb-0 en <main>, la fila llena exactamente hasta el
          borde inferior de la pantalla (antes calc(100vh-6.5rem) dejaba
          el padding inferior del layout como franja blanca). */}
      <div className="flex gap-6 h-full">
        {showSalesHistory ? (
          <div className="w-full h-full">
            <SalesHistory setShowSalesHistory={setShowSalesHistory} />
          </div>
        ) : !activeShift ? (
          <NoShiftPrompt
            onOpenShift={() => setShowOpenShiftDialog(true)}
            onViewHistory={() => setShowSalesHistory(true)}
          />
        ) : (
          <div className="flex gap-6 flex-1 min-w-0">
              <ProductGrid
                products={products}
                categories={categoryOptions}
                search={search}
                onSearchChange={setSearch}
                categoryId={categoryId}
                onCategoryChange={setCategoryId}
                isLoading={isLoading}
                totalItems={pagination.totalItems}
                hasMore={pagination.hasNextPage}
                onLoadMore={loadMore}
                onSubmitCode={handleCodeLookup}
                onAddToCart={addToCartWithSound}
                showSalesHistory={showSalesHistory}
                setShowSalesHistory={setShowSalesHistory}
                onAddExpense={() => setShowAddExpenseDialog(true)}
                onAddCapital={() => setShowAddCapitalDialog(true)}
                onViewExpenses={() => setShowViewExpensesDialog(true)}
                searchInputRef={searchInputRef}
              />
              <Cart
                cart={cart}
                onUpdateQuantity={updateQuantity}
                onSetQuantity={setQuantity}
                onRemoveFromCart={removeFromCart}
                onClearCart={clearCart}
                discountAmount={discountAmount}
                setDiscountAmount={setDiscountAmount}
                selectedCustomer={selectedCustomer}
                onSelectCustomer={setSelectedCustomer}
                onProcessSale={(paymentMethod: PaymentMethod, amountPaid: number, changeGiven: number, fiscal?: FiscalData) =>
                  handleProcessSale(paymentMethod, amountPaid, changeGiven, refresh, fiscal)
                }
                parkedSales={parkedSales}
                onParkSale={parkSale}
                onResumeParked={resumeParkedSale}
                onRemoveParked={removeParkedSale}
                paymentDialogOpen={paymentDialogOpen}
                onPaymentDialogOpenChange={setPaymentDialogOpen}
                parkedDialogOpen={parkedDialogOpen}
                onParkedDialogOpenChange={setParkedDialogOpen}
              />
          </div>
        )}
      </div>

      <OpenShiftDialog
        isOpen={showOpenShiftDialog}
        onClose={() => setShowOpenShiftDialog(false)}
      />

      <AddExpenseDialog
        isOpen={showAddExpenseDialog}
        onClose={() => setShowAddExpenseDialog(false)}
      />
      <AddCapitalDialog
        isOpen={showAddCapitalDialog}
        onClose={() => setShowAddCapitalDialog(false)}
      />
      <ViewExpensesDialog
        isOpen={showViewExpensesDialog}
        onClose={() => setShowViewExpensesDialog(false)}
      />
    </>
  );
}
