import type { Metadata, Viewport } from 'next';
import './globals.css';
import 'leaflet/dist/leaflet.css';

export const metadata: Metadata = {
  title: 'GeoVerify | IoT GNSS-RTK Land Survey & DILRMP Verification Platform',
  description:
    'Government-grade Real-Time IoT Land Surveying WebGIS Dashboard, NTRIP RTK Rover Emulator & Cryptographic QR-Coded Survey Reports',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body
        className="bg-slate-950 text-slate-100 min-h-screen antialiased font-sans"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
