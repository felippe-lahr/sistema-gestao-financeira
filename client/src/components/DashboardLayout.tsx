import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ModeToggle } from "@/components/mode-toggle";
import { trpc } from "@/lib/trpc";
import { BiometricLock, markFreshLogin } from "@/components/BiometricLock";
import { PullToRefresh } from "@/components/PullToRefresh";
import { PushResync } from "@/components/PushResync";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import { getLoginUrl } from "@/const";
import { LegalFooter } from "@/components/LegalFooter";
import { useIsMobile } from "@/hooks/useMobile";
import { LayoutDashboard, LogOut, Menu, Building2, Receipt, Settings, Clock, User, Eye, EyeOff, Calendar, ShieldCheck, Crown, Landmark, CreditCard, Smartphone, TrendingUp, Shield, Zap, BarChart2, PieChart, ArrowUpDown, Wallet, Banknote, Bell } from "lucide-react";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { toast } from "sonner";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DashboardLayoutSkeleton } from './DashboardLayoutSkeleton';
import { Button } from "./ui/button";
import { OnboardingTour } from './OnboardingTour';
import { InputOTP, InputOTPGroup, InputOTPSlot } from "./ui/input-otp";

// Componente de Login
function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // No app instalado (PWA) "Manter conectado" já vem marcado: a ideia é ficar
  // sempre logado e desbloquear com Face ID.
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
    } catch {
      return false;
    }
  });
  const [emailNotVerified, setEmailNotVerified] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // ─── Estado do 2FA no login ─────────────────────────────────────────────────────────────────────────────
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);
  const [twoFactorOpenId, setTwoFactorOpenId] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [twoFaLoading, setTwoFaLoading] = useState(false);

  // Validação só pelo botão "Verificar" (ou Enter) — colar o código não
  // dispara o login sozinho.
  const handleVerify2FA = async () => {
    const code = totpCode;
    if (code.length !== 6) {
      toast.error("Digite o código de 6 dígitos do aplicativo");
      return;
    }
    setTwoFaLoading(true);
    try {
      const response = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openId: twoFactorOpenId, code, rememberMe }),
      });
      // Respostas de erro podem não ser JSON (ex.: 429 do rate limit).
      const data = await response.json().catch(() => ({} as any));
      if (response.status === 429) {
        toast.error(data.error || "Muitas tentativas. Aguarde alguns minutos e tente novamente.");
        return;
      }
      if (response.ok && data.success) {
        toast.success("Login realizado com sucesso!");
        localStorage.setItem('showFinancialValues', JSON.stringify(false));
        localStorage.setItem('rememberMe', JSON.stringify(rememberMe));
        markFreshLogin();
        window.location.href = '/';
      } else {
        toast.error(data.error || "Código incorreto. Tente novamente.");
        setTotpCode("");
      }
    } catch {
      toast.error("Erro ao verificar código 2FA");
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error("Preencha email e senha");
      return;
    }
    setEmailNotVerified(false);
    setIsLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe }),
      });
      // O rate limit de login responde texto puro, não JSON.
      const raw = await response.text();
      let data: any;
      try { data = JSON.parse(raw); } catch { data = { error: raw }; }
      if (response.ok) {
        // Verificar se o 2FA é necessário
        if (data.requiresTwoFactor) {
          setTwoFactorOpenId(data.openId);
          setRequiresTwoFactor(true);
          setTotpCode("");
          setIsLoading(false);
          return;
        }
        toast.success("Login realizado com sucesso!");
        // Definir valores como ocultos por padrão
        localStorage.setItem('showFinancialValues', JSON.stringify(false));
        // Salvar preferência de rememberMe para controle de inatividade
        localStorage.setItem('rememberMe', JSON.stringify(rememberMe));
        markFreshLogin();
        // Redirecionar para página de entidades
        window.location.href = '/';
      } else if (data.code === "EMAIL_NOT_VERIFIED") {
        setEmailNotVerified(true);
        setUnverifiedEmail(data.email || email);
      } else {
        toast.error(data.error || "Email ou senha incorretos");
      }
    } catch (error) {
      toast.error("Erro ao fazer login");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0) return;
    setResendLoading(true);
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: unverifiedEmail }),
      });
      const data = await response.json();
      if (response.ok) {
        toast.success("Novo link de verificação enviado! Verifique sua caixa de entrada.");
        setResendCooldown(60);
        const interval = setInterval(() => {
          setResendCooldown((prev) => {
            if (prev <= 1) { clearInterval(interval); return 0; }
            return prev - 1;
          });
        }, 1000);
      } else {
        toast.error(data.error || "Erro ao reenviar e-mail");
      }
    } catch {
      toast.error("Erro de conexão");
    } finally {
      setResendLoading(false);
    }
  };

  // Painel direito reutilizável
  const RightPanel = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <div
      className="hidden lg:flex lg:w-1/2 xl:w-3/5 relative overflow-hidden flex-col items-center justify-center p-12"
      style={{ background: 'linear-gradient(145deg, #0A3270 0%, #1255A8 38%, #1a67c2 68%, #0E4A99 100%)' }}
    >
      {/* Large background blobs */}
      <div className="absolute pointer-events-none" style={{ width: 420, height: 420, borderRadius: '50%', background: 'radial-gradient(circle, rgba(100,120,255,0.22) 0%, transparent 70%)', top: '-8%', right: '-5%' }} />
      <div className="absolute pointer-events-none" style={{ width: 360, height: 360, borderRadius: '50%', background: 'radial-gradient(circle, rgba(80,40,180,0.2) 0%, transparent 70%)', bottom: '-6%', left: '-4%' }} />
      <div className="absolute pointer-events-none" style={{ width: 280, height: 280, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,255,255,0.04) 0%, transparent 70%)', top: '40%', left: '20%' }} />

      {/* Decorative rings */}
      <div className="absolute pointer-events-none" style={{ width: 500, height: 500, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.04)', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }} />

      {/* ══ FLOATING WIDGETS ══ */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">

        {/* ① Line chart — LARGE, topo-esquerda */}
        <div className="lf2 absolute" style={{ top: '2%', left: '1%' }}>
          <div style={{ width: 270, borderRadius: 18, background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(20px)', padding: '14px 16px 12px', boxShadow: '0 24px 64px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
              <div>
                <div style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Patrimônio Total</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'white', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>R$142.580</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(74,222,128,0.2)', borderRadius: 20, padding: '3px 8px' }}>
                <span style={{ fontSize: 10, color: '#4ADE80', fontWeight: 700 }}>↑ 8,4%</span>
              </div>
            </div>
            <svg width="238" height="64" viewBox="0 0 238 64">
              <defs>
                <linearGradient id="lg1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.25)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0)" />
                </linearGradient>
              </defs>
              <path d="M0,58 C30,52 45,42 75,36 C100,30 118,44 148,24 C168,10 198,18 238,8 L238,64 L0,64 Z" fill="url(#lg1)" />
              <path d="M0,58 C30,52 45,42 75,36 C100,30 118,44 148,24 C168,10 198,18 238,8" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="148" cy="24" r="4" fill="white" opacity="0.9" />
              <circle cx="238" cy="8" r="4" fill="white" />
            </svg>
          </div>
        </div>

        {/* ② Bar chart — LARGE, topo-direita */}
        <div className="lf4 absolute" style={{ top: '4%', right: '1%' }}>
          <div style={{ width: 248, borderRadius: 18, background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(20px)', padding: '14px 16px 12px', boxShadow: '0 20px 56px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.18)' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 12 }}>Receitas x Despesas</div>
            <svg width="216" height="72" viewBox="0 0 216 72">
              {[
                { h: 32, x: 0, g: false }, { h: 48, x: 30, g: false }, { h: 38, x: 60, g: false },
                { h: 56, x: 90, g: false }, { h: 44, x: 120, g: true }, { h: 62, x: 150, g: true }, { h: 52, x: 180, g: true },
              ].map(({ h, x, g }, i) => (
                <rect key={i} x={x} y={72 - h} width="22" height={h} rx="5"
                  fill={g ? 'rgba(74,222,128,0.75)' : 'rgba(255,255,255,0.22)'} />
              ))}
              <line x1="0" y1="71.5" x2="216" y2="71.5" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
            </svg>
            <div style={{ display: 'flex', gap: 14, marginTop: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <div style={{ width: 8, height: 8, borderRadius: 2, background: 'rgba(255,255,255,0.3)' }} />
                <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)' }}>Despesas</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <div style={{ width: 8, height: 8, borderRadius: 2, background: 'rgba(74,222,128,0.75)' }} />
                <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)' }}>Receitas</span>
              </div>
            </div>
          </div>
        </div>

        {/* ③ Credit card — LARGE, lado esquerdo do texto */}
        <div className="lf1 absolute" style={{ top: '35%', left: '0%' }}>
          <div style={{ width: 250, borderRadius: 20, background: 'linear-gradient(135deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.07) 100%)', backdropFilter: 'blur(20px)', padding: '18px 20px 16px', boxShadow: '0 24px 64px rgba(0,0,0,0.24), inset 0 1px 0 rgba(255,255,255,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <div style={{ width: 36, height: 26, borderRadius: 5, background: 'rgba(218,165,32,0.55)', position: 'relative', overflow: 'hidden' }}>
                <svg width="36" height="26" viewBox="0 0 36 26" style={{ position: 'absolute', inset: 0 }}>
                  <line x1="0" y1="9" x2="36" y2="9" stroke="rgba(0,0,0,0.15)" strokeWidth="1" />
                  <line x1="0" y1="17" x2="36" y2="17" stroke="rgba(0,0,0,0.15)" strokeWidth="1" />
                  <line x1="12" y1="0" x2="12" y2="26" stroke="rgba(0,0,0,0.15)" strokeWidth="1" />
                  <line x1="24" y1="0" x2="24" y2="26" stroke="rgba(0,0,0,0.15)" strokeWidth="1" />
                </svg>
              </div>
              <div style={{ display: 'flex' }}>
                <div style={{ width: 26, height: 26, borderRadius: '50%', background: 'rgba(220,50,50,0.7)' }} />
                <div style={{ width: 26, height: 26, borderRadius: '50%', background: 'rgba(255,140,0,0.6)', marginLeft: -10 }} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
              {['••••', '••••', '••••', '3452'].map((p, i) => (
                <span key={i} style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.8)', letterSpacing: '0.08em' }}>{p}</span>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 8, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 2 }}>Portador</div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.9)' }}>DEMO USER</div>
              </div>
              <div>
                <div style={{ fontSize: 8, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 2 }}>Validade</div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.9)' }}>12/28</div>
              </div>
            </div>
          </div>
        </div>

        {/* ④ Donut chart — lado direito do texto */}
        <div className="lf6 absolute" style={{ top: '38%', right: '2%' }}>
          <div style={{ width: 128, height: 128, borderRadius: '50%', background: 'rgba(255,255,255,0.09)', backdropFilter: 'blur(16px)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 16px 48px rgba(0,0,0,0.2)' }}>
            <svg width="108" height="108" viewBox="0 0 108 108">
              <circle cx="54" cy="54" r="40" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="16" />
              <circle cx="54" cy="54" r="40" fill="none" stroke="rgba(74,222,128,0.8)" strokeWidth="16"
                strokeDasharray="100.53 150.8" strokeDashoffset="0" transform="rotate(-90 54 54)" />
              <circle cx="54" cy="54" r="40" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="16"
                strokeDasharray="75.4 175.93" strokeDashoffset="-100.53" transform="rotate(-90 54 54)" />
              <circle cx="54" cy="54" r="40" fill="none" stroke="rgba(248,113,113,0.65)" strokeWidth="16"
                strokeDasharray="75.4 175.93" strokeDashoffset="-175.93" transform="rotate(-90 54 54)" />
              <text x="54" y="50" textAnchor="middle" fill="white" fontSize="13" fontWeight="800">68%</text>
              <text x="54" y="63" textAnchor="middle" fill="rgba(255,255,255,0.5)" fontSize="8">pago</text>
            </svg>
          </div>
        </div>

        {/* ⑤ Transaction list — LARGE, base-esquerda */}
        <div className="lf3 absolute" style={{ bottom: '2%', left: '1%' }}>
          <div style={{ width: 248, borderRadius: 18, background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(20px)', padding: '14px 16px', boxShadow: '0 20px 56px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.18)' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 12 }}>Últimas Transações</div>
            {[
              { icon: '↑', bg: 'rgba(74,222,128,0.22)', color: '#4ADE80', name: 'Salário', sub: 'Renda · Bradesco', amount: '+R$8.500', ac: '#4ADE80' },
              { icon: '↓', bg: 'rgba(248,113,113,0.22)', color: '#F87171', name: 'Aluguel', sub: 'Moradia · Itaú', amount: '-R$2.200', ac: '#F87171' },
              { icon: '↓', bg: 'rgba(248,113,113,0.22)', color: '#F87171', name: 'Fatura Cartão', sub: 'Cartão · Bradesco', amount: '-R$769,06', ac: '#F87171' },
              { icon: '↑', bg: 'rgba(74,222,128,0.22)', color: '#4ADE80', name: 'Freelance', sub: 'Renda · Nubank', amount: '+R$3.200', ac: '#4ADE80' },
            ].map((tx, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 9, paddingBottom: i < 3 ? 9 : 0, borderBottom: i < 3 ? '1px solid rgba(255,255,255,0.06)' : 'none', marginBottom: i < 3 ? 9 : 0 }}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: tx.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 13, color: tx.color, fontWeight: 700 }}>{tx.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.88)' }}>{tx.name}</div>
                  <div style={{ fontSize: 8.5, color: 'rgba(255,255,255,0.38)', marginTop: 1 }}>{tx.sub}</div>
                </div>
                <div style={{ fontSize: 10, fontWeight: 700, color: tx.ac, flexShrink: 0 }}>{tx.amount}</div>
              </div>
            ))}
          </div>
        </div>

        {/* ⑥ Summary — MEDIUM, base-direita superior */}
        <div className="lf5 absolute" style={{ bottom: '24%', right: '2%' }}>
          <div style={{ width: 150, borderRadius: 16, background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(16px)', padding: '12px 14px', boxShadow: '0 14px 44px rgba(0,0,0,0.18)' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10 }}>Resumo</div>
            {[
              { label: 'Receitas', val: '+R$12.5k', color: '#4ADE80' },
              { label: 'Despesas', val: '-R$8.3k', color: '#F87171' },
              { label: 'Saldo', val: '+R$4.2k', color: 'white' },
            ].map((s, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: i < 2 ? 6 : 0 }}>
                <span style={{ fontSize: 9.5, color: 'rgba(255,255,255,0.5)' }}>{s.label}</span>
                <span style={{ fontSize: 10, fontWeight: 700, color: s.color }}>{s.val}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ⑦ Contas — SMALL, base-direita inferior */}
        <div className="lf8 absolute" style={{ bottom: '3%', right: '2%' }}>
          <div style={{ width: 130, borderRadius: 14, background: 'rgba(255,255,255,0.09)', backdropFilter: 'blur(14px)', padding: '10px 12px', boxShadow: '0 10px 34px rgba(0,0,0,0.16)' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>Contas</div>
            {[
              { label: 'Pagas', val: '14', color: '#4ADE80' },
              { label: 'Pendentes', val: '3', color: '#FBBF24' },
              { label: 'Vencidas', val: '1', color: '#F87171' },
            ].map((r, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: i < 2 ? 5 : 0 }}>
                <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)' }}>{r.label}</span>
                <span style={{ fontSize: 10, fontWeight: 700, color: r.color }}>{r.val}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ⑧ Coin badges — preenchem os espaços entre os widgets e o texto central */}
        {([
          { top: '30%', left: '32%' },
          { bottom: '16%', left: '52%' },
          { top: '12%', left: '48%' },
        ] as React.CSSProperties[]).map((pos, i) => (
          <div key={i} className={`lf${i + 1} absolute`} style={pos}>
            <div style={{ width: 46, height: 46, borderRadius: '50%', background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(10px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 24px rgba(0,0,0,0.18)' }}>
              <span style={{ fontSize: 8, fontWeight: 800, color: 'rgba(255,255,255,0.7)' }}>R$</span>
            </div>
          </div>
        ))}

        {/* ⑨ Lock badge */}
        <div className="lf7 absolute" style={{ bottom: '28%', right: '28%' }}>
          <div style={{ width: 46, height: 46, borderRadius: '50%', background: 'rgba(255,255,255,0.08)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 24px rgba(0,0,0,0.16)' }}>
            <svg width="20" height="22" viewBox="0 0 20 22" fill="none">
              <rect x="2" y="9" width="16" height="12" rx="3" fill="rgba(255,255,255,0.5)" />
              <path d="M5 9V6a5 5 0 0 1 10 0v3" stroke="rgba(255,255,255,0.7)" strokeWidth="2" strokeLinecap="round" />
              <circle cx="10" cy="15" r="2" fill="rgba(255,255,255,0.9)" />
            </svg>
          </div>
        </div>

      </div>
      {/* ══ / FLOATING WIDGETS ══ */}

      {/* Main content — centered */}
      <div className="relative z-10 text-center" style={{ maxWidth: 360 }}>
        <div className="flex justify-center mb-8">
          <img src="/logo-unifique-pro-white.png" alt="UnifiquePro" style={{ width: 300, height: 'auto' }} />
        </div>

        <h2 style={{ fontSize: 30, fontWeight: 700, color: '#FFFFFF', lineHeight: 1.25, marginBottom: 14, letterSpacing: '-0.025em' }}>
          {title}
        </h2>
        {subtitle && (
          <p style={{ color: 'rgba(255,255,255,0.58)', fontSize: 15, lineHeight: 1.75, marginBottom: 44 }}>
            {subtitle}
          </p>
        )}

        <div className="grid grid-cols-3 gap-6" style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: 32 }}>
          {[
            { value: '500+', label: 'empresas' },
            { value: 'R$2M+', label: 'gerenciados' },
            { value: '99.9%', label: 'uptime' },
          ].map((stat) => (
            <div key={stat.label} className="text-center">
              <div style={{ fontSize: 24, fontWeight: 800, color: '#FFFFFF', fontVariantNumeric: 'tabular-nums' }}>{stat.value}</div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.42)', marginTop: 4 }}>{stat.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  // Se o 2FA for necessário, exibir a tela de verificação
  if (requiresTwoFactor) {
    return (
      <div className="flex min-h-screen">
        {/* Painel esquerdo — 2FA limpo */}
        <div
          className="flex-1 flex items-center justify-center p-6 sm:p-10 min-h-screen"
          style={{ background: 'var(--bg-surface)' }}
        >
          <div className="w-full max-w-md">
            <div className="mb-8 text-center">
              <div className="flex justify-center mb-4">
                <div className="p-3 rounded-full" style={{ background: 'var(--accent-soft)' }}>
                  <Smartphone style={{ width: 32, height: 32, color: 'var(--primary)' }} />
                </div>
              </div>
              <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
                Verificação em dois fatores
              </h1>
              <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
                Abra o <strong style={{ color: 'var(--text-secondary)' }}>Google Authenticator</strong> e insira o código de 6 dígitos gerado para o <strong style={{ color: 'var(--text-secondary)' }}>UnifiquePro</strong>.
              </p>
            </div>

            <div className="space-y-6">
              <div className="flex justify-center">
                <InputOTP maxLength={6} value={totpCode} onChange={(value) => setTotpCode(value)} autoFocus inputMode="numeric" autoComplete="one-time-code" onKeyDown={(e) => { if (e.key === "Enter" && totpCode.length === 6 && !twoFaLoading) handleVerify2FA(); }}>
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
              </div>
              <Button onClick={handleVerify2FA} className="w-full" disabled={twoFaLoading || totpCode.length !== 6} style={{ height: 50 }}>
                {twoFaLoading ? "Verificando..." : "Verificar e Entrar"}
              </Button>
              <button
                type="button"
                onClick={() => { setRequiresTwoFactor(false); setTotpCode(""); }}
                style={{ width: '100%', fontSize: 14, color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer' }}
                className="hover:text-[#3C3C44] dark:hover:text-[#C4C4D0] transition-colors"
              >
                ← Voltar ao login
              </button>
            </div>
          </div>
        </div>

        <RightPanel title="Segurança em primeiro lugar" subtitle="Seu acesso está protegido com autenticação de dois fatores." />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen" style={{ fontFamily: "'Manrope', system-ui, sans-serif" }}>
      {/* Painel esquerdo — formulário limpo */}
      <div
        className="flex-1 flex flex-col min-h-screen"
        style={{ background: 'var(--bg-surface)' }}
      >
        <div className="flex-1 flex items-center justify-center p-6 sm:p-10 w-full">
        <div className="w-full max-w-md">
          {/* Título */}
          <div className="mb-8">
            <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Seja bem-vindo
            </h1>
            <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>Faça seu login ou cadastre-se</p>
          </div>

          {/* Alerta e-mail não verificado */}
          {emailNotVerified && (
            <div
              className="mb-5 rounded-[12px] p-4 space-y-3"
              style={{ background: 'var(--amber-bg)', border: '1px solid var(--amber-border)' }}
            >
              <span style={{ color: '#7a5c00', fontSize: 14, fontWeight: 600 }} className="dark:text-amber-300">
                E-mail não verificado
              </span>
              <p style={{ fontSize: 13, lineHeight: 1.5 }} className="text-amber-800 dark:text-amber-400">
                Verifique sua caixa de entrada e clique no link de ativação enviado para{" "}
                <strong>{unverifiedEmail}</strong>.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={handleResendVerification}
                disabled={resendLoading || resendCooldown > 0}
              >
                {resendLoading ? "Enviando..." : resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : "Reenviar e-mail de verificação"}
              </Button>
            </div>
          )}

          {/* Botão Google */}
          <a
            href={rememberMe ? "/api/auth/google?remember=1" : "/api/auth/google"}
            onClick={() => { try { localStorage.setItem("pendingRememberMe", String(rememberMe)); } catch {} }}
            className="flex items-center justify-center gap-3 w-full transition-all border border-[#E4E4E8] dark:border-[#2C2C3C] rounded-[12px] hover:bg-[#F6F6F8] dark:hover:bg-[#252532]"
            style={{
              height: 50,
              padding: '0 16px',
              background: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
              fontWeight: 500,
              fontSize: 14,
              marginBottom: 20,
              textDecoration: 'none',
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style={{ width: 20, height: 20, flexShrink: 0 }}>
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            Entrar com Google
          </a>

          {/* Divisor */}
          <div className="relative mb-5">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-[#ECECEF] dark:border-[#2C2C3C]" />
            </div>
            <div className="relative flex justify-center">
              <span className="px-3 text-[11px] uppercase tracking-widest text-[#A6A6AE] dark:text-[#60607A]" style={{ background: 'var(--bg-surface)' }}>
                ou entre com e-mail
              </span>
            </div>
          </div>

          {/* Formulário */}
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-[13px] font-semibold text-[#3C3C44] dark:text-[#C4C4D0]">
                E-mail
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-[13px] font-semibold text-[#3C3C44] dark:text-[#C4C4D0]">
                Senha
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Sua senha"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  style={{ paddingRight: 48 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors text-[#A6A6AE] dark:text-[#60607A] hover:text-[#5C5C66] dark:hover:text-[#A0A0B8]"
                  style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                >
                  {showPassword ? <EyeOff style={{ width: 16, height: 16 }} /> : <Eye style={{ width: 16, height: 16 }} />}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="rememberMe"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  style={{ width: 16, height: 16, borderRadius: 4, border: '1px solid #E4E4E8', accentColor: '#1a67c2', cursor: 'pointer' }}
                />
                <Label htmlFor="rememberMe" className="text-[13px] font-normal text-[#5C5C66] dark:text-[#A0A0B8] cursor-pointer">
                  Manter conectado neste aparelho
                </Label>
              </div>
              <a
                href="/recuperar-senha"
                style={{ fontSize: 13, color: 'var(--primary)', fontWeight: 500, textDecoration: 'none' }}
                className="hover:underline transition-colors"
              >
                Esqueci minha senha
              </a>
            </div>

            <Button type="submit" className="w-full" disabled={isLoading} style={{ height: 50 }}>
              {isLoading ? "Entrando..." : "Entrar"}
            </Button>
          </form>

          <p className="mt-6 text-center text-[14px] text-[#8A8A92] dark:text-[#80809A]">
            Não tem uma conta?{" "}
            <a
              href="/signup"
              style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}
              className="hover:underline transition-colors"
            >
              Cadastre-se gratuitamente
            </a>
          </p>
        </div>
        </div>

        <LegalFooter />
      </div>

      <RightPanel
        title="Controle total das suas finanças"
        subtitle="Gerencie transações, investimentos e patrimônio de múltiplas entidades em um único lugar."
      />
    </div>
  );
}

/** Cor da faixa superior (topo mobile e cabeçalho do menu lateral). */
const BRAND_BAR = "#1661B5";

/**
 * Logo da marca. `onBrand`: sobre a faixa azul, sempre todo branco.
 * Caso contrário: claro = símbolo #1661B5 + texto preto; escuro = todo branco.
 */
function BrandLogo({ className = "", style, onBrand = false }: { className?: string; style?: React.CSSProperties; onBrand?: boolean }) {
  if (onBrand) {
    return <img src="/logo-unifique-pro-white.png" alt="UnifiquePro" className={`w-auto ${className}`} style={style} />;
  }
  return (
    <>
      <img src="/logo-unifique-pro-header-light.png" alt="UnifiquePro" className={`w-auto dark:hidden ${className}`} style={style} />
      <img src="/logo-unifique-pro-white.png" alt="UnifiquePro" className={`w-auto hidden dark:block ${className}`} style={style} />
    </>
  );
}

const menuItems = [
  { icon: LayoutDashboard, label: "Início", path: "/" },
  { icon: Building2, label: "Entidades", path: "/entities" },
  { icon: Receipt, label: "Transações", path: "/transactions" },
  { icon: Landmark, label: "Contas Bancárias", path: "/bank-accounts" },
  { icon: CreditCard, label: "Cartões", path: "/credit-cards" },
  { icon: Calendar, label: "Agenda", path: "/agenda" },
  { icon: Bell, label: "Notificações", path: "/notificacoes" },
  { icon: Settings, label: "Configurações", path: "/settings" },
];

function LiveClock() {
  const [time, setTime] = useState(new Date());
  const { state } = useSidebar();
  const isCollapsed = state === "collapsed";

  useEffect(() => {
    const interval = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'America/Sao_Paulo'
    });
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'America/Sao_Paulo'
    });
  };

  if (isCollapsed) {
    return (
      <div className="flex items-center justify-center px-2 py-1.5">
        <Clock className="h-4 w-4 text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-0.5 px-2 py-1.5 text-center border-b border-[#ECECEF] dark:border-[#2C2C3C]">
      <div className="text-xs font-mono text-[#A6A6AE] dark:text-[#60607A]">
        {formatDate(time)}
      </div>
      <div className="text-sm font-mono font-medium tracking-wider text-[#5C5C66] dark:text-[#A0A0B8]" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {formatTime(time)}
      </div>
    </div>
  );
}

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 252;
const MIN_WIDTH = 200;
const MAX_WIDTH = 480;

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user, logout } = useAuth();
  const [, setLocation] = useLocation();
  const inactivityTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Tipo real da sessão vem do servidor (a marcação local pode se perder:
  // login pelo Google, dados limpos, outro contexto do iPhone)
  const { data: sessionInfo } = trpc.auth.sessionInfo.useQuery(undefined, { enabled: !!user, staleTime: 5 * 60 * 1000 });

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  useEffect(() => {
    if (!user || !sessionInfo) return; // aguarda saber o tipo da sessão
    // "Manter conectado neste aparelho" marcado no login
    const rememberMe = sessionInfo.rememberMe;
    try { localStorage.setItem('rememberMe', JSON.stringify(rememberMe)); } catch {}

    // Com rememberMe não há timer de inatividade: a sessão é controlada pelo
    // JWT (30 dias, renovados a cada uso — server/_core/context.ts)
    if (rememberMe) {
      console.log('[Auth] RememberMe ativo - timer de inatividade desabilitado');
      return;
    }

    // Sem rememberMe: logout após 30min de inatividade
    const INACTIVITY_TIMEOUT = 30 * 60 * 1000;
    const resetTimer = () => {
      if (inactivityTimeoutRef.current) clearTimeout(inactivityTimeoutRef.current);
      inactivityTimeoutRef.current = setTimeout(() => {
        localStorage.removeItem('rememberMe');
        logout();
        setLocation('/');
      }, INACTIVITY_TIMEOUT);
    };
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(event => window.addEventListener(event, resetTimer));
    resetTimer();
    return () => {
      events.forEach(event => window.removeEventListener(event, resetTimer));
      if (inactivityTimeoutRef.current) clearTimeout(inactivityTimeoutRef.current);
    };
  }, [logout, setLocation, user, sessionInfo?.rememberMe]);

  if (loading) {
    return <DashboardLayoutSkeleton />
  }

  if (!user) {
    return <LoginForm />;
  }

  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();

  useEffect(() => {
    if (isCollapsed) {
      setIsResizing(false);
    }
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          style={{ background: 'var(--bg-surface)', borderRight: '1px solid var(--border-default)' }}
          disableTransition={isResizing}
        >
          {/* Sidebar Header - Logo */}
          <SidebarHeader style={{ padding: '18px 16px 16px', background: BRAND_BAR, marginBottom: 8 }}>
            <div className="flex items-center gap-2">
              <button
                onClick={toggleSidebar}
                className="flex items-center justify-center rounded-[10px] transition-colors focus:outline-none hover:bg-white/15"
                style={{ width: 36, height: 36 }}
                aria-label="Toggle navigation"
              >
                <Menu style={{ width: 20, height: 20, color: '#FFFFFF' }} />
              </button>
              {!isCollapsed && (
                <div className="flex items-center min-w-0">
                  <BrandLogo onBrand className="h-8" style={{ maxWidth: 160 }} />
                </div>
              )}
            </div>
          </SidebarHeader>

          <SidebarContent className="gap-0 flex flex-col">
            <SidebarMenu style={{ padding: '4px 10px', flex: 1 }}>
              {/* Main nav items */}
              {menuItems.map(item => {
                const isActive = location === item.path;
                const tourId = {
                  '/': 'nav-home',
                  '/entities': 'nav-entities',
                  '/transactions': 'nav-transactions',
                  '/bank-accounts': 'nav-bank-accounts',
                  '/agenda': 'nav-agenda',
                  '/settings': 'nav-settings',
                }[item.path];
                return (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton
                      isActive={isActive}
                      onClick={() => setLocation(item.path)}
                      tooltip={item.label}
                      data-tour={tourId}
                      style={{
                        height: 38,
                        borderRadius: 10,
                        padding: '0 12px',
                        fontSize: 14,
                        fontWeight: isActive ? 600 : 500,
                        color: isActive ? 'var(--primary)' : 'var(--text-tertiary)',
                        background: isActive ? 'var(--sidebar-accent)' : 'transparent',
                        transition: 'all 0.15s',
                      }}
                    >
                      <item.icon
                        style={{ width: 17, height: 17, color: isActive ? 'var(--primary)' : 'var(--text-muted)', flexShrink: 0 }}
                      />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}

              {/* Divider */}
              {!isCollapsed && (
                <div style={{ margin: '8px 4px', borderTop: '1px solid var(--border-default)' }} />
              )}

              {/* Secondary nav - Plans */}
              <SidebarMenuItem key="/planos">
                <SidebarMenuButton
                  isActive={location === "/planos"}
                  onClick={() => setLocation("/planos")}
                  tooltip="Planos"
                  style={{
                    height: 38,
                    borderRadius: 10,
                    padding: '0 12px',
                    fontSize: 14,
                    fontWeight: location === "/planos" ? 600 : 500,
                    color: location === "/planos" ? 'var(--primary)' : 'var(--text-tertiary)',
                    background: location === "/planos" ? 'var(--sidebar-accent)' : 'transparent',
                    transition: 'all 0.15s',
                  }}
                >
                  <Crown style={{ width: 17, height: 17, color: location === "/planos" ? 'var(--primary)' : 'var(--text-muted)', flexShrink: 0 }} />
                  <span>Planos</span>
                </SidebarMenuButton>
              </SidebarMenuItem>

              {user?.role === "admin" && (
                <SidebarMenuItem key="/admin">
                  <SidebarMenuButton
                    isActive={location === "/admin"}
                    onClick={() => setLocation("/admin")}
                    tooltip="Painel Admin"
                    style={{
                      height: 38,
                      borderRadius: 10,
                      padding: '0 12px',
                      fontSize: 14,
                      fontWeight: location === "/admin" ? 600 : 500,
                      color: location === "/admin" ? 'var(--primary)' : 'var(--text-tertiary)',
                      background: location === "/admin" ? 'var(--sidebar-accent)' : 'transparent',
                      transition: 'all 0.15s',
                    }}
                  >
                    <ShieldCheck style={{ width: 17, height: 17, color: location === "/admin" ? 'var(--primary)' : 'var(--text-muted)', flexShrink: 0 }} />
                    <span>Painel Admin</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarContent>

          <SidebarFooter style={{ padding: '12px 10px calc(16px + env(safe-area-inset-bottom))' }}>
            {/* Version + date */}
            <div className="group-data-[collapsible=icon]:hidden px-2 mb-2">
              <p className="text-[11px] text-center select-none text-[#8A8A92] dark:text-[#60607A]">
                v{__APP_VERSION__} · {__APP_BUILD__}
              </p>
            </div>

            {/* Celular: relógio e tema ficam de fora (o tema está na barra do topo) */}
            {!isMobile && <LiveClock />}

            {/* Mode toggle */}
            {!isMobile && (
              <div className="flex items-center justify-center my-2">
                <ModeToggle />
              </div>
            )}

            {/* User avatar card */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  data-tour="user-menu"
                  className="flex items-center gap-3 w-full text-left focus:outline-none transition-all group-data-[collapsible=icon]:justify-center rounded-[12px] border border-[#EDEDF0] dark:border-[#2C2C3C] bg-[#F6F6F8] dark:bg-[#1C1C24] hover:border-[#D6D6DC] dark:hover:border-[#3C3C50]"
                  style={{ padding: '10px 12px' }}
                >
                  <Avatar style={{ width: 32, height: 32, flexShrink: 0 }}>
                    <AvatarFallback className="text-[12px] font-semibold bg-[#EBF3FC] dark:bg-[#1E2D4A] text-[#1a67c2] dark:text-[#93C5FD]">
                      {user?.name?.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                    <p className="text-[13px] font-semibold text-[#16161A] dark:text-[#F0F0F6] overflow-hidden text-ellipsis whitespace-nowrap leading-[1.3]">
                      {user?.name || "-"}
                    </p>
                    <p className="text-[11px] text-[#8A8A92] dark:text-[#60607A] overflow-hidden text-ellipsis whitespace-nowrap mt-0.5">
                      {user?.email || "-"}
                    </p>
                  </div>
                  <LogOut className="w-[14px] h-[14px] text-[#A6A6AE] dark:text-[#60607A] shrink-0 group-data-[collapsible=icon]:hidden" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={() => window.location.href = '/profile'}
                  className="cursor-pointer"
                >
                  <User className="mr-2 h-4 w-4" />
                  <span>Meu Perfil</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>Sair</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>

        <div
          className={`absolute top-0 right-0 w-1 h-full cursor-col-resize transition-colors ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => {
            if (isCollapsed) return;
            setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#1a67c233'; }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
        />
      </div>

      {/* min-w-0: conteúdo largo (ex.: grade da agenda) rola dentro dele, sem alargar a página */}
      <SidebarInset className="min-w-0" style={{ background: 'var(--bg-page)' }}>
        {isMobile && (
          // Fundo sólido (sem opacity): o conteúdo rolado não pode aparecer por trás.
          <div
            className="flex h-14 items-center justify-between gap-2 px-3 sticky top-0 z-40"
            style={{ background: BRAND_BAR, paddingTop: 'env(safe-area-inset-top)', boxSizing: 'content-box' }}
          >
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Abrir menu"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white active:bg-white/15"
              >
                <Menu className="h-6 w-6" />
              </button>
              {/* Cada página já tem seu título (h1); no topo fica a marca. */}
              <BrandLogo onBrand className="h-8" style={{ maxWidth: 170 }} />
            </div>
            <ModeToggle className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-white/30 dark:bg-white/10" />
          </div>
        )}
        {/* Mobile: borda única de 16px aqui; páginas não somam a delas (ver
            `.app-main .container` em index.css e os wrappers `py-4 md:p-6`). */}
        {isMobile && <PullToRefresh />}
        <main className="app-main flex-1 min-w-0 px-4 pt-1 pb-10 md:px-[38px] md:pt-[30px] md:pb-14">{children}</main>
      </SidebarInset>
      <OnboardingTour />
      {user && <BiometricLock userId={user.id} userName={user.name} onSignOut={logout} />}
      {user && <PushResync />}
    </>
  );
}
