import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { bootstrapSession } from './services/api';
import { RequireAuth, RequirePermission } from './routes/guards';
import AdminLayout from './layouts/AdminLayout';
import LoginPage from './pages/LoginPage';
import Toaster from './components/Toaster';
import { Spinner } from './components/ui';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ProductsPage = lazy(() => import('./pages/products/ProductsPage'));
const ProductFormPage = lazy(() => import('./pages/products/ProductFormPage'));
const CategoriesPage = lazy(() => import('./pages/catalog/CategoriesPage'));
const BrandsPage = lazy(() => import('./pages/catalog/BrandsPage'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const OrdersPage = lazy(() => import('./pages/orders/OrdersPage'));
const OrderDetailPage = lazy(() => import('./pages/orders/OrderDetailPage'));
const ReturnsPage = lazy(() => import('./pages/orders/ReturnsPage'));
const CustomersPage = lazy(() => import('./pages/customers/CustomersPage'));
const CustomerDetailPage = lazy(() => import('./pages/customers/CustomerDetailPage'));
const CouponsPage = lazy(() => import('./pages/marketing/CouponsPage'));
const PromotionsPage = lazy(() => import('./pages/marketing/PromotionsPage'));
const ContentPage = lazy(() => import('./pages/ContentPage'));
const ReviewsPage = lazy(() => import('./pages/ReviewsPage'));
const SupportPage = lazy(() => import('./pages/support/SupportPage'));
const AiSettingsPage = lazy(() => import('./pages/ai/AiSettingsPage'));
const VoiceLogsPage = lazy(() => import('./pages/ai/VoiceLogsPage'));
const KnowledgePage = lazy(() => import('./pages/ai/KnowledgePage'));
const StaffPage = lazy(() => import('./pages/admin/StaffPage'));
const AuditLogsPage = lazy(() => import('./pages/admin/AuditLogsPage'));
const SettingsPage = lazy(() => import('./pages/admin/SettingsPage'));
const NotificationsPage = lazy(() => import('./pages/admin/NotificationsPage'));

const guarded = (perm, el) => <RequirePermission perm={perm}>{el}</RequirePermission>;

export default function App() {
  useEffect(() => { bootstrapSession(); }, []);
  return (
    <>
      <Suspense fallback={<div className="flex h-64 items-center justify-center"><Spinner className="h-6 w-6 text-brand-600" /></div>}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth><AdminLayout /></RequireAuth>}>
            <Route index element={guarded('dashboard:read', <DashboardPage />)} />
            <Route path="products" element={guarded('products:read', <ProductsPage />)} />
            <Route path="products/new" element={guarded('products:write', <ProductFormPage />)} />
            <Route path="products/:id" element={guarded('products:read', <ProductFormPage />)} />
            <Route path="categories" element={guarded('products:read', <CategoriesPage />)} />
            <Route path="brands" element={guarded('products:read', <BrandsPage />)} />
            <Route path="inventory" element={guarded('inventory:read', <InventoryPage />)} />
            <Route path="orders" element={guarded('orders:read', <OrdersPage />)} />
            <Route path="orders/:id" element={guarded('orders:read', <OrderDetailPage />)} />
            <Route path="returns" element={guarded('orders:read', <ReturnsPage />)} />
            <Route path="customers" element={guarded('customers:read', <CustomersPage />)} />
            <Route path="customers/:id" element={guarded('customers:read', <CustomerDetailPage />)} />
            <Route path="coupons" element={guarded('coupons:write', <CouponsPage />)} />
            <Route path="promotions" element={guarded('coupons:write', <PromotionsPage />)} />
            <Route path="content" element={guarded('content:write', <ContentPage />)} />
            <Route path="reviews" element={guarded('reviews:moderate', <ReviewsPage />)} />
            <Route path="support" element={guarded('support:read', <SupportPage />)} />
            <Route path="support/:id" element={guarded('support:read', <SupportPage />)} />
            <Route path="ai" element={guarded('ai:manage', <AiSettingsPage />)} />
            <Route path="voice" element={guarded('ai:manage', <VoiceLogsPage />)} />
            <Route path="knowledge" element={guarded('knowledge:manage', <KnowledgePage />)} />
            <Route path="staff" element={guarded('roles:manage', <StaffPage />)} />
            <Route path="audit-logs" element={guarded('audit:read', <AuditLogsPage />)} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
      <Toaster />
    </>
  );
}
