"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { apiUrl } from "@/lib/api";
import {
  buildAuthPath,
  getStoredAuthRedirectPath,
  safeAuthRedirectPath,
  storeAuthRedirectPath,
} from "@/lib/authRedirect";

type RegisterType = "user" | "pzss-club";

type VerifiedPzssClub = {
  id: number;
  short_name: string;
  full_name: string;
  license_number: string;
  address?: string;
};

type ClubRegistrationCheck = {
  account_status: string | null;
  email_matches: boolean | null;
};

const requiredConsents = [
  {
    id: "termsAccepted",
    label: "Akceptuję Regulamin",
    linkHref: "/regulamin",
    linkLabel: "Przeczytaj Regulamin",
  },
  {
    id: "privacyAccepted",
    label: "Zapoznałem się z polityką prywatności",
    linkHref: "/polityka-prywatnosci",
    linkLabel: "Przeczytaj Politykę prywatności",
  },
  {
    id: "resultsPublicationAccepted",
    label: "Rozumiem zasady publikacji wyników i rankingów",
    linkHref: "/publikacja-wynikow",
    linkLabel: "Przeczytaj zasady publikacji wyników",
  },
] as const;

type ConsentId = typeof requiredConsents[number]["id"];

const CONSENT_REQUIRED_MESSAGE = "Zgody są wymagane!";
const EMPTY_REGISTRATION_HONEYPOT = "";

function validatePassword(password: string) {
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasMinLength = password.length >= 8;

  return hasUppercase && hasNumber && hasMinLength;
}

function validateEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function positiveIntegerParam(value: string | null) {
  const parsedValue = Number(value);

  return Number.isInteger(parsedValue) && parsedValue > 0
    ? parsedValue
    : null;
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const invitedClubId = positiveIntegerParam(searchParams.get("club_invite"));
  const initialType: RegisterType = searchParams.get("type") === "pzss-club"
    ? "pzss-club"
    : "user";
  const inviteRedirectPath = invitedClubId ? `/profile?club_invite=${invitedClubId}` : "";
  const redirectPath = safeAuthRedirectPath(searchParams.get("next"))
    || inviteRedirectPath
    || getStoredAuthRedirectPath();
  const [registerType, setRegisterType] = useState<RegisterType>(initialType);
  const [invitedClub, setInvitedClub] = useState<VerifiedPzssClub | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [clubShortName, setClubShortName] = useState("");
  const [clubFullName, setClubFullName] = useState("");
  const [clubPhoneNumber, setClubPhoneNumber] = useState("");
  const [catalogClubs, setCatalogClubs] = useState<VerifiedPzssClub[]>([]);
  const [catalogClubId, setCatalogClubId] = useState("");
  const [clubLicense, setClubLicense] = useState("");
  const [clubRegistrationCheck, setClubRegistrationCheck] = useState<ClubRegistrationCheck | null>(null);
  const [company, setCompany] = useState(EMPTY_REGISTRATION_HONEYPOT);
  const formStartedAtMsRef = useRef(0);
  const [consents, setConsents] = useState<Record<ConsentId, boolean>>({
    termsAccepted: false,
    privacyAccepted: false,
    resultsPublicationAccepted: false,
  });
  const [showConsentErrors, setShowConsentErrors] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl("/pzss-clubs/catalog"), { cache: "no-store" })
      .then((response) => response.ok ? response.json() : [])
      .then((clubs: VerifiedPzssClub[]) => { if (!cancelled) setCatalogClubs(clubs); })
      .catch(() => { if (!cancelled) setCatalogClubs([]); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (registerType !== "pzss-club" || !catalogClubId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(apiUrl("/pzss-clubs/registration-check"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalog_club_id: Number(catalogClubId), email: validateEmail(email.trim()) ? email.trim() : "" }),
      }).then(async (response) => {
        if (!response.ok) throw new Error("Nie udało się sprawdzić klubu");
        return response.json() as Promise<ClubRegistrationCheck>;
      }).then((result) => { if (!cancelled) setClubRegistrationCheck(result); })
        .catch(() => { if (!cancelled) setClubRegistrationCheck(null); });
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [registerType, catalogClubId, email]);

  useEffect(() => {
    if (!invitedClubId) {
      return;
    }

    let ignore = false;

    async function loadInvitedClub() {
      try {
        const response = await fetch(apiUrl("/pzss-clubs/verified"), {
          cache: "no-store",
        });
        const data: VerifiedPzssClub[] = response.ok
          ? await response.json()
          : [];

        if (ignore) {
          return;
        }

        setInvitedClub(data.find((club) => club.id === invitedClubId) || null);
      } catch (error) {
        console.error(error);
        if (!ignore) {
          setInvitedClub(null);
        }
      }
    }

    void loadInvitedClub();

    return () => {
      ignore = true;
    };
  }, [invitedClubId]);

  function updateConsent(consentId: ConsentId, checked: boolean) {
    const nextConsents = {
      ...consents,
      [consentId]: checked,
    };

    setConsents(nextConsents);

    if (requiredConsents.every((consent) => nextConsents[consent.id])) {
      setShowConsentErrors(false);
      setMessage((currentMessage) => (
        currentMessage === CONSENT_REQUIRED_MESSAGE ? "" : currentMessage
      ));
    }
  }

  const initializeRegistrationForm = useCallback((element: HTMLFormElement | null) => {
    if (element && !formStartedAtMsRef.current) {
      formStartedAtMsRef.current = Date.now();
    }
  }, []);

  const resetRegistrationTrap = useCallback(() => {
    setCompany(EMPTY_REGISTRATION_HONEYPOT);
    formStartedAtMsRef.current = Date.now();
  }, []);

  async function handleRegister() {
    setMessage("");

    if (!validateEmail(email)) {
      setMessage("Podaj poprawny adres e-mail");
      return;
    }

    if (registerType === "pzss-club" && (!catalogClubId || !clubLicense.trim())) {
      setMessage("Wybierz klub z listy i podaj numer licencji PZSS");
      return;
    }

    if (registerType === "pzss-club" && !clubShortName.trim()) {
      setMessage("Podaj nazwę skróconą klubu zgodną z PZSS");
      return;
    }

    if (registerType === "pzss-club" && !clubFullName.trim()) {
      setMessage("Podaj pełną nazwę klubu zgodną z PZSS");
      return;
    }

    if (password !== repeatPassword) {
      setMessage("Hasła nie są identyczne");
      return;
    }

    if (!validatePassword(password)) {
      setMessage("Hasło musi mieć minimum 8 znaków, 1 dużą literę i 1 cyfrę");
      return;
    }

    if (!requiredConsents.every((consent) => consents[consent.id])) {
      setShowConsentErrors(true);
      setMessage(CONSENT_REQUIRED_MESSAGE);
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        apiUrl(registerType === "pzss-club" ? "/register/pzss-club" : "/register"),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(registerType === "pzss-club"
            ? {
                catalog_club_id: Number(catalogClubId),
                license_number: clubLicense.trim(),
                short_name: clubShortName.trim(),
                full_name: clubFullName.trim(),
                email,
                phone_number: clubPhoneNumber.trim(),
                password,
                terms_accepted: consents.termsAccepted,
                privacy_policy_accepted: consents.privacyAccepted,
                results_publication_accepted: consents.resultsPublicationAccepted,
                redirect_path: redirectPath,
                company,
                form_started_at_ms: formStartedAtMsRef.current,
              }
            : {
                email,
                password,
                terms_accepted: consents.termsAccepted,
                privacy_policy_accepted: consents.privacyAccepted,
                results_publication_accepted: consents.resultsPublicationAccepted,
                redirect_path: redirectPath,
                company,
                form_started_at_ms: formStartedAtMsRef.current,
              }
          ),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się utworzyć konta");
        return;
      }

      if (data.message === "E-mail już istnieje") {
        setMessage("Ten e-mail jest już zajęty");
        return;
      }

      const successMessage = registerType === "pzss-club"
        ? "Konto klubu zostało utworzone. Aktywuj je linkiem z e-maila, a potem poczekaj na weryfikację administratora"
        : "Konto zostało utworzone. Aktywuj je linkiem z e-maila";

      setEmail("");
      setPassword("");
      setRepeatPassword("");
      setClubShortName("");
      setClubFullName("");
      setClubPhoneNumber("");
      setCatalogClubId("");
      setClubLicense("");
      setClubRegistrationCheck(null);
      setConsents({
        termsAccepted: false,
        privacyAccepted: false,
        resultsPublicationAccepted: false,
      });
      resetRegistrationTrap();
      setShowConsentErrors(false);
      if (redirectPath) {
        storeAuthRedirectPath(redirectPath);
      }
      window.alert(successMessage);
      router.push(buildAuthPath("/login", redirectPath));
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem");
    } finally {
      setLoading(false);
    }
  }

  const isClubRegistration = registerType === "pzss-club";
  const visibleInvitedClub = invitedClub?.id === invitedClubId ? invitedClub : null;

  return (
    <main className="min-h-screen w-full flex items-center justify-center px-6 py-10">
      <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl p-8">
        <div className="mb-6 grid grid-cols-2 rounded-xl bg-gray-100 p-1">
          <button
            type="button"
            onClick={() => setRegisterType("user")}
            className={`rounded-lg px-4 py-3 font-bold transition ${!isClubRegistration ? "bg-green-900 text-white" : "text-gray-700"}`}
          >
            Użytkownik
          </button>

          <button
            type="button"
            onClick={() => setRegisterType("pzss-club")}
            className={`rounded-lg px-4 py-3 font-bold transition ${isClubRegistration ? "bg-green-900 text-white" : "text-gray-700"}`}
          >
            Klub PZSS
          </button>
        </div>

        <h1 className="text-4xl font-bold text-black mb-2 text-center">
          {isClubRegistration ? "Rejestracja klubu PZSS" : "Rejestracja"}
        </h1>

        <p className="text-gray-500 text-center mb-8">
          {isClubRegistration
            ? "Konto zostanie aktywowane mailem, a potem ręcznie zweryfikowane przez administratora"
            : "Utwórz nowe konto"}
        </p>

        {!isClubRegistration && visibleInvitedClub && (
          <div className="mb-6 rounded-2xl border border-green-200 bg-green-50 p-4 text-green-950">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-green-700">
              Zaproszenie z klubu
            </p>
            <p className="mt-2 text-lg font-black">
              {visibleInvitedClub.short_name}
            </p>
            {visibleInvitedClub.full_name && visibleInvitedClub.full_name !== visibleInvitedClub.short_name && (
              <p className="mt-1 text-sm font-semibold text-green-800">
                {visibleInvitedClub.full_name}
              </p>
            )}
            <p className="mt-3 text-sm leading-6 text-green-800">
              Po aktywacji konta przejdziesz do profilu z automatycznie wybranym klubem. Uzupełnij dane i zapisz profil, aby klub mógł potwierdzić członkostwo.
            </p>
          </div>
        )}

        <form
          ref={initializeRegistrationForm}
          onSubmit={(event) => {
            event.preventDefault();
            void handleRegister();
          }}
          className="flex flex-col gap-4"
        >
          <div aria-hidden="true" className="absolute left-[-10000px] top-auto h-px w-px overflow-hidden">
            <input
              type="text"
              name="company"
              tabIndex={-1}
              autoComplete="off"
              value={company}
              onChange={(event) => setCompany(event.target.value)}
            />
          </div>

          {isClubRegistration && (
            <>
              <label htmlFor="catalog-club">Klub PZSS</label>
              <input id="catalog-club" required value={clubShortName} onChange={(event) => {
                setCatalogClubId("");
                setClubRegistrationCheck(null);
                setClubShortName(event.target.value);
                setClubFullName("");
                setClubLicense("");
              }} placeholder="Wpisz nazwę skróconą i wybierz klub z listy" className="border border-gray-300 rounded-xl px-4 py-3 text-black" />
              {!catalogClubId && clubShortName.trim().length >= 2 && <div className="max-h-48 overflow-auto rounded-xl border border-gray-300 bg-white text-black">{catalogClubs.filter((club) => club.short_name.toLocaleLowerCase("pl").includes(clubShortName.toLocaleLowerCase("pl"))).slice(0, 20).map((club) => <button type="button" key={club.id} onClick={() => { setClubRegistrationCheck(null); setCatalogClubId(String(club.id)); setClubShortName(club.short_name); setClubFullName(club.full_name); }} className="block w-full px-3 py-2 text-left hover:bg-gray-100"><strong>{club.short_name}</strong><span className="block text-sm">{club.full_name} • {club.address || "brak adresu"} • {club.license_number || "brak licencji"}</span></button>)}</div>}
              {catalogClubId && <p className="text-sm text-gray-600">Wybrano: {clubFullName} • {catalogClubs.find((club) => String(club.id) === catalogClubId)?.address || "brak adresu"}</p>}
              {clubRegistrationCheck?.account_status === "approved" && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">Ten klub ma już zweryfikowane konto. <Link className="underline" href={buildAuthPath("/login", redirectPath)}>Zaloguj się</Link>.</p>}
              {clubRegistrationCheck?.account_status && clubRegistrationCheck.account_status !== "approved" && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">Zgłoszenie dla tego klubu już istnieje. <Link className="underline" href={buildAuthPath("/login", redirectPath)}>Zaloguj się</Link> lub skontaktuj się z administratorem.</p>}
              <input required value={clubLicense} onChange={(event) => setClubLicense(event.target.value)} placeholder="Numer licencji klubu PZSS" className="border border-gray-300 rounded-xl px-4 py-3 text-black" />
              <p className="text-sm text-gray-600">Adres e-mail musi być zgodny z adresem wybranego klubu na liście PZSS. Jeśli jest nieaktualny lub go brakuje, uzupełnij dane w <a href="https://soz.pzss.org.pl/Clubs" target="_blank" rel="noopener noreferrer" className="font-semibold underline">systemie PZSS</a> i poczekaj na aktualizację listy w naszym systemie.</p>
            </>
          )}

          <input
            type="email"
            required
            value={email}
            onChange={(event) => { setEmail(event.target.value); setClubRegistrationCheck(null); }}
            placeholder={isClubRegistration ? "E-mail tak jak w PZSS" : "Adres e-mail"}
            className="border border-gray-300 rounded-xl px-4 py-3 text-black"
          />

          {isClubRegistration && clubRegistrationCheck?.email_matches === false && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Ten adres e-mail nie jest przypisany do wybranego klubu na aktualnej liście PZSS. Uzupełnij lub popraw dane w <a href="https://soz.pzss.org.pl/Clubs" target="_blank" rel="noopener noreferrer" className="font-bold underline">systemie PZSS</a>, a następnie poczekaj na aktualizację listy klubów w naszym systemie.</p>}

          {isClubRegistration && (
            <input
              type="tel"
              value={clubPhoneNumber}
              onChange={(event) => setClubPhoneNumber(event.target.value)}
              placeholder="Nr telefonu (opcjonalnie)"
              className="border border-gray-300 rounded-xl px-4 py-3 text-black"
            />
          )}

          <input
            type={showPassword ? "text" : "password"}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Hasło"
            className="border border-gray-300 rounded-xl px-4 py-3 text-black"
          />

          <input
            type={showPassword ? "text" : "password"}
            required
            value={repeatPassword}
            onChange={(event) => setRepeatPassword(event.target.value)}
            placeholder="Powtórz hasło"
            className="border border-gray-300 rounded-xl px-4 py-3 text-black"
          />

          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-gray-700">
            <input
              type="checkbox"
              checked={showPassword}
              onChange={(event) => setShowPassword(event.target.checked)}
              className="h-4 w-4 accent-green-900"
            />
            Pokaż hasło
          </label>

          <div className="text-sm text-gray-500">
            Hasło musi zawierać: minimum 8 znaków, 1 dużą literę i 1 cyfrę.
          </div>

          <fieldset className="space-y-3 rounded-2xl border border-gray-200 bg-gray-50 p-4">
            <legend className="px-1 text-sm font-bold text-gray-700">
              Wymagane zgody
            </legend>

            {requiredConsents.map((consent) => (
              <div
                key={consent.id}
                className={`rounded-xl border p-3 shadow-sm transition ${
                  showConsentErrors && !consents[consent.id]
                    ? "border-red-500 bg-red-50"
                    : "border-white bg-white"
                }`}
              >
                <label className="flex items-start gap-3 text-sm font-semibold text-black">
                  <input
                    type="checkbox"
                    aria-required="true"
                    aria-invalid={showConsentErrors && !consents[consent.id]}
                    checked={consents[consent.id]}
                    onChange={(event) => updateConsent(consent.id, event.target.checked)}
                    className={`mt-1 h-5 w-5 rounded accent-green-900 ${
                      showConsentErrors && !consents[consent.id]
                        ? "outline outline-2 outline-red-500"
                        : "border-gray-300"
                    }`}
                  />
                  <span>
                    {consent.label}
                  </span>
                </label>

                {showConsentErrors && !consents[consent.id] && (
                  <p className="ml-8 mt-1 text-sm font-semibold text-red-600">
                    Ta zgoda jest wymagana
                  </p>
                )}

                <Link
                  href={consent.linkHref}
                  className="ml-8 mt-1 block text-sm font-semibold text-green-900 underline-offset-4 hover:underline"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {consent.linkLabel}
                </Link>
              </div>
            ))}
          </fieldset>

          <button
            type="submit"
            disabled={loading || (isClubRegistration && Boolean(clubRegistrationCheck?.account_status || clubRegistrationCheck?.email_matches === false))}
            className="bg-green-900 text-white py-3 rounded-xl font-semibold hover:bg-green-800 transition disabled:opacity-50"
          >
            {loading ? "Tworzenie konta..." : isClubRegistration ? "Utwórz konto klubu" : "Utwórz konto"}
          </button>

          {message && (
            <p className="text-center text-black font-medium">
              {message}
            </p>
          )}
        </form>

        <div className="mt-6 text-center">
          <p className="text-black">Masz już konto?</p>
          <Link
            href={buildAuthPath("/login", redirectPath)}
            className="text-green-900 font-semibold"
          >
            Logowanie
          </Link>
        </div>
      </div>
    </main>
  );
}


export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
