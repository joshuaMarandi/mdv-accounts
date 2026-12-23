import type { Metadata, Viewport } from "next";
import { DM_Sans, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/shell/theme";
import { NavigationProgress } from "@/components/shell/navigation-progress";
import "./globals.css";

const dmSans = DM_Sans({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "MDV Accounts", template: "%s | MDV Accounts" },
  description: "Quotations, invoices, delivery notes, payments and project funds for every MDV business, connected to every MDV app.",
  applicationName: "MDV Accounts",
  icons: { icon: [{ url: "/brand/mdv-mark.svg", type: "image/svg+xml" }] },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0f3d34" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1714" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${dmSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <ThemeProvider>
          <NavigationProgress />
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
          <Toaster position="top-center" duration={5000} closeButton visibleToasts={4} />
        </ThemeProvider>
      </body>
    </html>
  );
}
