import { useCallback, useEffect, useRef, useState } from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Fingerprint, Loader2, ScanFace, ShieldCheck } from "lucide-react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";

/**
 * Bloqueio do app com Face ID / digital (WebAuthn, verificado no servidor).
 *
 * Configuração por aparelho (localStorage): qual credencial usar e após
 * quanto tempo fora do app ele bloqueia. O instante da última atividade é
 * gravado quando o app vai para segundo plano. Fora por 24h ou mais, o
 * desbloqueio pede o código do autenticador (2FA) em vez da biometria.
 */
const CONFIG_KEY = "biometricLock";
const LAST_ACTIVE_KEY = "biometricLastActiveAt";
const OFFER_DISMISSED_KEY = "biometricOfferDismissed";

export type BiometricConfig = { credentialId: string; delayMinutes: number; userId?: number };

export const BIOMETRIC_DELAY_OPTIONS = [
  { value: 0, label: "Sempre ao voltar ao app" },
  { value: 5, label: "Após 5 minutos fora" },
  { value: 15, label: "Após 15 minutos fora" },
  { value: 60, label: "Após 1 hora fora" },
  { value: 240, label: "Após 4 horas fora" },
  { value: 1440, label: "Após 24 horas fora" },
];
const DEFAULT_DELAY_MINUTES = 15;

export function getBiometricConfig(): BiometricConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    return raw ? (JSON.parse(raw) as BiometricConfig) : null;
  } catch {
    return null;
  }
}

export function setBiometricConfig(config: BiometricConfig | null) {
  try {
    if (config) localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    else localStorage.removeItem(CONFIG_KEY);
  } catch {}
}

function markActive() {
  try { localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now())); } catch {}
}

/** Fora do app por 24h ou mais: o desbloqueio pede o código do autenticador (2FA). */
const STRONG_AUTH_AFTER_MS = 24 * 60 * 60 * 1000;
/** "Sempre ao voltar": ignora saídas muito curtas (Face ID, câmera, seletor de arquivos). */
const MIN_AWAY_MS = 10 * 1000;
/** Desbloqueado nesta sessão do app (sobrevive ao reload das atualizações automáticas). */
const UNLOCKED_SESSION_KEY = "biometricUnlockedSession";

type LockLevel = "none" | "biometric" | "strong";

function awayMs(): number {
  try {
    return Date.now() - Number(localStorage.getItem(LAST_ACTIVE_KEY) || 0);
  } catch {
    return 0;
  }
}

function lockLevelFor(config: BiometricConfig | null, away: number): LockLevel {
  if (!config) return "none";
  if (away >= STRONG_AUTH_AFTER_MS) return "strong";
  return away >= Math.max(config.delayMinutes * 60 * 1000, MIN_AWAY_MS) ? "biometric" : "none";
}

// Estado do bloqueio compartilhado entre montagens: cada tela monta o layout de
// novo, então o bloqueio não pode ser recalculado a cada navegação.
let sharedLock: LockLevel | null = null;
const lockListeners = new Set<(l: LockLevel) => void>();
function setSharedLock(level: LockLevel) {
  sharedLock = level;
  try {
    if (level === "none") sessionStorage.setItem(UNLOCKED_SESSION_KEY, "1");
    else sessionStorage.removeItem(UNLOCKED_SESSION_KEY);
  } catch {}
  lockListeners.forEach((fn) => fn(level));
}
/** Estado atual do bloqueio (para outros componentes esperarem o desbloqueio). */
export function getLockLevel(): LockLevel {
  return sharedLock ?? "none";
}
export function onLockChange(fn: (l: LockLevel) => void): () => void {
  lockListeners.add(fn);
  return () => { lockListeners.delete(fn); };
}

/**
 * Chamado logo após um login completo (senha/código ou Google): o próprio login
 * já autenticou o usuário, então a tela de bloqueio não pode aparecer em seguida
 * (antes: login + pedido do código de novo, por causa do último uso antigo).
 */
export function markFreshLogin() {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    sessionStorage.setItem(UNLOCKED_SESSION_KEY, "1");
  } catch {}
  sharedLock = "none";
}

function initialLock(): LockLevel {
  if (sharedLock !== null) return sharedLock;
  let unlockedThisSession = false;
  try { unlockedThisSession = sessionStorage.getItem(UNLOCKED_SESSION_KEY) === "1"; } catch {}
  sharedLock = unlockedThisSession ? "none" : lockLevelFor(getBiometricConfig(), awayMs());
  return sharedLock;
}

/** Face ID / Touch ID / digital disponível neste aparelho? */
export async function isBiometricAvailable(): Promise<boolean> {
  try {
    return (
      typeof window !== "undefined" &&
      !!window.PublicKeyCredential &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}

const isApple = () => /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent);
export const biometricLabel = () => (isApple() ? "Face ID" : "biometria");

/** Desafio do servidor fica válido 5 min; reaproveitamos por até 4. */
const OPTIONS_MAX_AGE_MS = 4 * 60 * 1000;

/** Mensagem legível para falhas do Face ID / WebAuthn (antes eram ignoradas). */
export function biometricErrorMessage(err: any): string {
  const name = err?.name || "";
  if (name === "NotAllowedError") return `${biometricLabel()} cancelado ou não permitido pelo aparelho. Toque de novo para tentar.`;
  if (name === "InvalidStateError") return `Este aparelho já está cadastrado. Desative e ative o ${biometricLabel()} novamente no Perfil.`;
  if (name === "SecurityError") return "O endereço do app não confere com o servidor (domínio). Avise o suporte.";
  if (name === "NotSupportedError") return `Este aparelho não suporta ${biometricLabel()} pelo app.`;
  return err?.message ? `Não foi possível usar ${biometricLabel()}: ${err.message}` : `Não foi possível usar ${biometricLabel()} agora.`;
}

/**
 * Registra a biometria do aparelho e ativa o bloqueio.
 *
 * O iPhone só abre o Face ID se a chamada acontecer logo após o toque: por isso
 * o desafio é buscado ANTES (prepare) e o toque chama o Face ID na hora (enable).
 */
export function useEnableBiometric(userId?: number) {
  const optionsMutation = trpc.biometric.registrationOptions.useMutation();
  const registerMutation = trpc.biometric.register.useMutation();
  const utils = trpc.useUtils();
  const prepared = useRef<{ options: any; at: number } | null>(null);

  const prepare = useCallback(async () => {
    try {
      const options = await optionsMutation.mutateAsync();
      prepared.current = { options, at: Date.now() };
    } catch {
      prepared.current = null;
    }
  }, [optionsMutation]);

  const enable = useCallback(async (delayMinutes = DEFAULT_DELAY_MINUTES) => {
    const fresh = prepared.current && Date.now() - prepared.current.at < OPTIONS_MAX_AGE_MS;
    const optionsJSON = fresh ? prepared.current!.options : await optionsMutation.mutateAsync();
    prepared.current = null;
    const response = await startRegistration({ optionsJSON });
    const { credentialId } = await registerMutation.mutateAsync({ response, deviceName: navigator.userAgent.slice(0, 255) });
    setBiometricConfig({ credentialId, delayMinutes, userId });
    markActive();
    // O servidor passou a sessão para "manter conectado" (30 dias)
    utils.auth.sessionInfo.invalidate();
  }, [optionsMutation, registerMutation, userId, utils]);

  return { prepare, enable };
}

export function BiometricLock({ userId, userName, onSignOut }: { userId: number; userName?: string | null; onSignOut: () => void }) {
  const [lock, setLock] = useState<LockLevel>(() => {
    // Configuração de outro usuário (troca de conta no mesmo aparelho) é descartada
    const config = getBiometricConfig();
    if (config && config.userId !== undefined && config.userId !== userId) {
      setBiometricConfig(null);
      sharedLock = "none";
    }
    return initialLock();
  });
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [offerOpen, setOfferOpen] = useState(false);
  const optionsMutation = trpc.biometric.unlockOptions.useMutation();
  const unlockMutation = trpc.biometric.unlock.useMutation();
  const totpMutation = trpc.biometric.unlockWithTotp.useMutation();
  const { data: security, refetch: refetchSecurity } = trpc.biometric.securityInfo.useQuery(undefined, { enabled: false });
  const { prepare: prepareEnable, enable: enableBiometric } = useEnableBiometric(userId);
  // Desafio de desbloqueio buscado ao bloquear (o toque chama o Face ID na hora)
  const unlockPrepared = useRef<{ options: any; at: number } | null>(null);
  // Sem 2FA ativo na conta, o bloqueio de 24h usa só a biometria
  const needsCode = lock === "strong" && security?.totpEnabled === true;
  const locked = lock !== "none";

  // Status do 2FA consultado a cada bloqueio de 24h (pode ter mudado no Perfil)
  useEffect(() => {
    if (lock === "strong") refetchSecurity();
  }, [lock]);

  useEffect(() => {
    lockListeners.add(setLock);
    return () => { lockListeners.delete(setLock); };
  }, []);

  // Bloqueia ao voltar para o app depois do tempo configurado
  useEffect(() => {
    if (!locked) markActive();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (sharedLock === "none") markActive();
      } else if (sharedLock === "none" && !busy) {
        const level = lockLevelFor(getBiometricConfig(), awayMs());
        if (level !== "none") setSharedLock(level);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onVisibility);
    };
  }, [locked, busy]);

  const prepareUnlock = async () => {
    const config = getBiometricConfig();
    if (!config) return;
    try {
      const { options } = await optionsMutation.mutateAsync({ credentialId: config.credentialId });
      unlockPrepared.current = options ? { options, at: Date.now() } : null;
      if (!options) {
        // Credencial removida no servidor: desliga o bloqueio neste aparelho
        setBiometricConfig(null);
        finishUnlock();
      }
    } catch {
      unlockPrepared.current = null;
    }
  };

  useEffect(() => {
    if (lock === "biometric" || (lock === "strong" && security?.totpEnabled === false)) prepareUnlock();
  }, [lock, security?.totpEnabled]);

  const finishUnlock = () => {
    markActive();
    setCode("");
    setSharedLock("none");
  };

  // Convite único após entrar com "Manter conectado" num aparelho compatível
  const { data: sessionInfo } = trpc.auth.sessionInfo.useQuery(undefined, { staleTime: 5 * 60 * 1000 });
  useEffect(() => {
    if (!sessionInfo?.rememberMe) return;
    (async () => {
      try {
        if (getBiometricConfig()) return;
        if (localStorage.getItem(OFFER_DISMISSED_KEY)) return;
        if (await isBiometricAvailable()) {
          prepareEnable();
          setOfferOpen(true);
        }
      } catch {}
    })();
  }, [sessionInfo?.rememberMe]);

  const unlock = async () => {
    const config = getBiometricConfig();
    if (!config) return finishUnlock();
    setBusy(true);
    try {
      let options = unlockPrepared.current && Date.now() - unlockPrepared.current.at < OPTIONS_MAX_AGE_MS
        ? unlockPrepared.current.options
        : null;
      unlockPrepared.current = null;
      if (!options) {
        ({ options } = await optionsMutation.mutateAsync({ credentialId: config.credentialId }));
        if (!options) {
          setBiometricConfig(null);
          finishUnlock();
          return;
        }
      }
      const response = await startAuthentication({ optionsJSON: options });
      const { verified } = await unlockMutation.mutateAsync({ response });
      if (verified) {
        finishUnlock();
      } else {
        toast.error("Não foi possível confirmar. Tente novamente.");
        prepareUnlock();
      }
    } catch (err: any) {
      toast.error(biometricErrorMessage(err));
      prepareUnlock();
    } finally {
      setBusy(false);
    }
  };

  const unlockWithCode = async () => {
    if (code.length !== 6) return;
    setBusy(true);
    try {
      const { verified } = await totpMutation.mutateAsync({ code });
      if (verified) finishUnlock();
      else {
        toast.error("Código incorreto. Verifique o aplicativo e tente novamente.");
        setCode("");
      }
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível verificar o código.");
    } finally {
      setBusy(false);
    }
  };

  const acceptOffer = async () => {
    setOfferOpen(false);
    try {
      await enableBiometric();
      toast.success(`Desbloqueio com ${biometricLabel()} ativado neste aparelho`);
    } catch (err: any) {
      toast.error(`${biometricErrorMessage(err)} Você pode ativar depois no Perfil.`);
    }
  };

  const dismissOffer = () => {
    setOfferOpen(false);
    try { localStorage.setItem(OFFER_DISMISSED_KEY, "1"); } catch {}
  };

  const Icon = isApple() ? ScanFace : Fingerprint;

  return (
    <>
      {locked && (
        <div
          className="fixed inset-0 z-[200] flex flex-col items-center justify-between px-6 text-white"
          style={{
            background: "linear-gradient(180deg, #1661B5 0%, #0F4C91 100%)",
            paddingTop: "calc(64px + env(safe-area-inset-top))",
            paddingBottom: "calc(40px + env(safe-area-inset-bottom))",
          }}
        >
          <img src="/logo-unifique-pro-white.png" alt="UnifiquePro" className="h-9 w-auto" />
          <div className="flex flex-col items-center gap-5 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-white/15">
              {needsCode ? <ShieldCheck className="h-10 w-10" /> : <Icon className="h-10 w-10" />}
            </div>
            <div>
              <p className="text-xl font-semibold">{userName ? `Olá, ${userName.split(" ")[0]}` : "App bloqueado"}</p>
              <p className="mt-1 max-w-xs text-sm text-white/80">
                {needsCode
                  ? "Faz mais de 24 horas desde o último acesso. Digite o código do Google Authenticator."
                  : `Use ${biometricLabel()} para desbloquear`}
              </p>
            </div>
            {needsCode ? (
              <div className="flex flex-col items-center gap-4">
                <InputOTP
                  maxLength={6}
                  value={code}
                  onChange={setCode}
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  onKeyDown={(e) => { if (e.key === "Enter") unlockWithCode(); }}
                >
                  <InputOTPGroup className="[&_[data-slot=input-otp-slot]]:bg-white [&_[data-slot=input-otp-slot]]:text-[#16161A]">
                    {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} />)}
                  </InputOTPGroup>
                </InputOTP>
                <Button
                  onClick={unlockWithCode}
                  disabled={busy || code.length !== 6}
                  className="h-12 w-64 rounded-xl bg-white text-[#1661B5] text-base font-semibold hover:bg-white/90"
                >
                  {busy && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
                  Verificar e desbloquear
                </Button>
              </div>
            ) : (
              <Button
                onClick={unlock}
                disabled={busy}
                className="h-12 w-64 rounded-xl bg-white text-[#1661B5] text-base font-semibold hover:bg-white/90"
              >
                {busy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Icon className="mr-2 h-5 w-5" />}
                Desbloquear
              </Button>
            )}
          </div>
          <button
            type="button"
            onClick={() => { setBiometricConfig(null); setSharedLock("none"); onSignOut(); }}
            className="text-sm text-white/80 underline-offset-4 hover:underline"
          >
            Sair e entrar com outra conta
          </button>
        </div>
      )}

      <Dialog open={offerOpen} onOpenChange={(open) => { if (!open) dismissOffer(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-[#E8F0FB] text-[#1661B5]">
              <Icon className="h-7 w-7" />
            </div>
            <DialogTitle className="text-center">Proteger o app com {biometricLabel()}?</DialogTitle>
            <DialogDescription className="text-center">
              Você continua conectado, mas o UnifiquePro pede {biometricLabel()} ao voltar para o app depois de 15 minutos
              fora. Dá para mudar isso depois no Perfil.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button className="h-11 w-full" onClick={acceptOffer}>Ativar {biometricLabel()}</Button>
            <Button variant="ghost" className="h-11 w-full" onClick={dismissOffer}>Agora não</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
