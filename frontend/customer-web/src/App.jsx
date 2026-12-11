import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import MainLayout from './layouts/MainLayout';
import AccountLayout from './layouts/AccountLayout';
import { GuestOnly, RequireAuth } from './routes/guards';
import Toaster from './components/common/Toaster';
import { PageLoader } from './components/common/ui';
import { refreshSession } from './services/apiClient';
import { useAuthStore } from './store/authStore';
import HomePage from './pages/HomePage';

const ProductListPage = lazy(() => import('./pages/ProductListPage'));
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage'));
const CategoriesPage = lazy(() => import('./pages/CategoriesPage'));
const CartPage = lazy(() => import('./pages/CartPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const OrderSuccessPage = lazy(() => import('./pages/OrderSuccessPage'));
const AssistantPage = lazy(() => import('./pages/AssistantPage'));
const StaticPage = lazy(() => import('./pages/StaticPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const LoginPage = lazy(() => import('./pages/auth/LoginPage'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage'));
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmailPage'));
const ProfilePage = lazy(() => import('./pages/account/ProfilePage'));
const AddressesPage = lazy(() => import('./pages/account/AddressesPage'));
const OrdersPage = lazy(() => import('./pages/account/OrdersPage'));
const OrderDetailPage = lazy(() => import('./pages/account/OrderDetailPage'));
const WishlistPage = lazy(() => import('./pages/account/WishlistPage'));
const NotificationsPage = lazy(() => import('./pages/account/NotificationsPage'));
const ReturnsPage = lazy(() => import('./pages/account/ReturnsPage'));
const SupportPage = lazy(() => import('./pages/account/SupportPage'));

/** Restores the session once on load from the httpOnly refresh cookie (silently). */
function useSessionBootstrap() {
  useEffect(() => {
    const { setStatus, clear } = useAuthStore.getState();
    setStatus('loading');
    refreshSession().catch(() => clear());
  }, []);
}

function SearchRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/products${search}`} replace />;
}

export default function App() {
  useSessionBootstrap();
  return (
    <>
      <Toaster />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<MainLayout />}>
            <Route index element={<HomePage />} />
            <Route path="products" element={<ProductListPage />} />
            <Route path="search" element={<SearchRedirect />} />
            <Route path="products/:slug" element={<ProductDetailPage />} />
            <Route path="categories" element={<CategoriesPage />} />
            <Route path="cart" element={<CartPage />} />
            <Route path="checkout" element={<CheckoutPage />} />
            <Route path="order-success/:orderNumber" element={<OrderSuccessPage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="pages/:slug" element={<StaticPage />} />
            <Route path="reset-password" element={<ResetPasswordPage />} />
            <Route path="verify-email" element={<VerifyEmailPage />} />

            <Route element={<GuestOnly />}>
              <Route path="login" element={<LoginPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
            </Route>

            <Route element={<RequireAuth />}>
              <Route element={<AccountLayout />}>
                <Route path="account" element={<Navigate to="/account/profile" replace />} />
                <Route path="account/profile" element={<ProfilePage />} />
                <Route path="account/addresses" element={<AddressesPage />} />
                <Route path="account/orders" element={<OrdersPage />} />
                <Route path="account/orders/:id" element={<OrderDetailPage />} />
                <Route path="account/notifications" element={<NotificationsPage />} />
                <Route path="account/returns" element={<ReturnsPage />} />
                <Route path="account/refunds" element={<ReturnsPage initialTab="refunds" />} />
                <Route path="wishlist" element={<WishlistPage />} />
                <Route path="support" element={<SupportPage />} />
              </Route>
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}
