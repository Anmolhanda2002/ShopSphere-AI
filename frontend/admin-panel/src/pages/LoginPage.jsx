import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Sparkles } from 'lucide-react';
import { login } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { errorMessage } from '../utils/format';
import { Field, Spinner } from '../components/ui';

const schema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Password is required') });

export default function LoginPage() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const loc = useLocation();
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  if (user) return <Navigate to={loc.state?.from || '/'} replace />;

  const onSubmit = async ({ email, password }) => {
    setError('');
    try {
      await login(email, password);
      navigate(loc.state?.from || '/', { replace: true });
    } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 to-indigo-50 p-4">
      <form onSubmit={handleSubmit(onSubmit)} className="card w-full max-w-sm space-y-4 p-6" noValidate>
        <div className="text-center">
          <Sparkles className="mx-auto h-8 w-8 text-brand-600" aria-hidden="true" />
          <h1 className="mt-2 text-lg font-semibold">ShopSphere Admin</h1>
          <p className="text-sm text-slate-500">Staff sign in</p>
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <Field label="Email" error={errors.email?.message}>{(id) => <input id={id} type="email" autoComplete="username" className="input" {...register('email')} />}</Field>
        <Field label="Password" error={errors.password?.message}>{(id) => <input id={id} type="password" autoComplete="current-password" className="input" {...register('password')} />}</Field>
        <button type="submit" className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting && <Spinner />}Sign in</button>
      </form>
    </div>
  );
}
