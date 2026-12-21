'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { useAuth } from '@/contexts/AuthContext';
import { hasModuleAccess, moduleForPath } from '@/lib/auth/permissions';

interface AppLayoutProps {
  children: React.ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, ready } = useAuth();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (ready && !user) {
      router.replace('/sign-up-login-screen');
    }
  }, [ready, user, router]);

  if (!ready || !user) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3"
        style={{ background: 'var(--background)', color: 'var(--muted-foreground)' }}
      >
        <div
          className="h-8 w-8 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: 'var(--primary)', borderTopColor: 'transparent' }}
        />
        <span style={{ fontSize: 13.5, fontWeight: 500 }}>
          {ready ? 'Redirecting to sign in…' : 'Verifying session…'}
        </span>
      </div>
    );
  }

  const allowed = hasModuleAccess(user.roleKey, moduleForPath(pathname));

  return (
    <div className="min-h-screen" style={{ background: 'var(--background)' }}>
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      <Topbar sidebarCollapsed={collapsed} />
      <main
        className="content-transition min-h-screen"
        style={{
          marginLeft: collapsed ? 64 : 240,
          paddingTop: 60,
        }}
      >
        <div className="w-full max-w-screen-2xl mx-auto px-6 lg:px-8 xl:px-10 py-6">
          {allowed ? (
            children
          ) : (
            <div className="card max-w-lg mx-auto mt-12 text-center">
              <div
                className="mx-auto mb-3 rounded-full flex items-center justify-center"
                style={{ width: 44, height: 44, background: '#FEE2E2', color: '#991B1B' }}
              >
                <ShieldAlert size={22} />
              </div>
              <h2 style={{ fontSize: 18, fontWeight: 700 }}>Access Restricted</h2>
              <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginTop: 6 }}>
                Your role ({user.role}) does not have permission to access this module.
              </p>
              <Link href="/" className="btn-primary mt-5 inline-flex" style={{ textDecoration: 'none' }}>
                Back to Overview
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
