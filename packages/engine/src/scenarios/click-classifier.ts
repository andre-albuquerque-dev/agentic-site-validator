/**
 * Which elements a scenario may click (ADR-0009, section 5): only UI controls
 * that change what the page shows, such as menu toggles, tabs, accordion
 * headers, carousel arrows and dialog buttons. Everything else is refused, and
 * refusal is the default: an element the rules cannot place is not clicked.
 * Pure, so every rule is tested without a browser; the executor reads the facts
 * from the element itself right before the click.
 */

/** What the executor reads from an element before it may click it. */
export interface ElementFacts {
  /** Lower-case tag name, such as `button`. */
  tag: string;
  role?: string | undefined;
  /** The `type` attribute, lower case. */
  type?: string | undefined;
  /** The `href` attribute as written. */
  href?: string | undefined;
  download: boolean;
  /** Inside a `form`, or tied to one with the `form` attribute. */
  inForm: boolean;
  /** The accessible name, or the visible text when there is none. */
  name: string;
  expanded?: string | undefined;
  hasPopup?: string | undefined;
  controls: boolean;
  isSummary: boolean;
  inDialog: boolean;
  inCarousel: boolean;
  disabled: boolean;
}

export type UiControl =
  'menu-toggle' | 'disclosure' | 'accordion' | 'tab' | 'carousel-control' | 'dialog-open' | 'dialog-close';

export type ClickDecision = { allow: true; control: UiControl } | { allow: false; reason: string };

/**
 * Names of controls that act on the visitor's behalf: buying, paying, deleting,
 * signing up or in, sending, sharing, downloading, and accepting consent. In
 * English, Portuguese and Spanish, matched as whole words without accents.
 */
export const DENY_WORDS: readonly string[] = [
  // English
  'buy',
  'purchase',
  'order',
  'pay',
  'payment',
  'checkout',
  'check out',
  'cart',
  'bag',
  'basket',
  'delete',
  'remove',
  'subscribe',
  'unsubscribe',
  'sign up',
  'signup',
  'register',
  'log in',
  'login',
  'sign in',
  'log out',
  'logout',
  'sign out',
  'download',
  'share',
  'send',
  'submit',
  'confirm',
  'donate',
  'book',
  'reserve',
  'apply',
  'accept',
  'agree',
  'allow',
  // Portuguese
  'comprar',
  'compre',
  'pagar',
  'pagamento',
  'finalizar',
  'carrinho',
  'sacola',
  'adicionar',
  'excluir',
  'apagar',
  'remover',
  'deletar',
  'assinar',
  'assine',
  'inscrever',
  'inscreva',
  'cadastrar',
  'cadastre',
  'entrar',
  'sair',
  'baixar',
  'compartilhar',
  'enviar',
  'confirmar',
  'doar',
  'reservar',
  'contratar',
  'aceitar',
  'aceito',
  'concordo',
  'permitir',
  // Spanish
  'anadir',
  'agregar',
  'carrito',
  'eliminar',
  'borrar',
  'suscribir',
  'suscribirse',
  'registrarse',
  'iniciar sesion',
  'salir',
  'descargar',
  'compartir',
  'confirmar',
  'donar',
  'aceptar',
  'acepto',
];

const fold = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const DENY = new RegExp(`(?:^|[^\\p{L}\\p{N}])(${DENY_WORDS.join('|')})(?=$|[^\\p{L}\\p{N}])`, 'u');

/** The deny-list word in a name, if any. */
export function deniedWord(name: string): string | undefined {
  return DENY.exec(fold(name))?.[1];
}

/** Names that close a dialog, folded: lower case, without accents. */
export const CLOSE_NAME = /^(?:close|dismiss|fechar|cerrar|x)\b|^[×✕✖]$/u;
const CAROUSEL = /\b(?:next|previous|prev|slide|proximo|anterior|siguiente|avancar|voltar)\b|^[‹›←→<>❮❯]$/u;

/** Refusals in order: the first whose test holds is the reason. */
const REFUSALS: readonly [(el: ElementFacts) => boolean, (el: ElementFacts) => string][] = [
  [(el) => el.disabled, () => 'disabled'],
  [
    (el) => deniedWord(el.name) !== undefined,
    (el) => `its name matches the deny list ("${deniedWord(el.name) ?? ''}")`,
  ],
  [(el) => el.download, () => 'a download link'],
  [
    (el) => el.tag === 'a' && el.href !== undefined && !el.href.startsWith('#'),
    () => 'a link to another page',
  ],
  [(el) => el.type === 'submit' || (el.tag === 'input' && el.type === 'image'), () => 'a submit button'],
  [(el) => el.inForm, () => 'inside a form'],
  [
    (el) => !(el.tag === 'button' || el.isSummary || el.role === 'button' || el.role === 'tab'),
    () => 'not a button',
  ],
];

const isToggle = (el: ElementFacts): boolean => el.expanded === 'true' || el.expanded === 'false';

/** Controls in order: the first whose test holds names the element. */
const CONTROLS: readonly [(el: ElementFacts, name: string) => boolean, (el: ElementFacts) => UiControl][] = [
  [(el) => el.isSummary, () => 'accordion'],
  [(el) => el.role === 'tab', () => 'tab'],
  [(el) => el.hasPopup === 'dialog', () => 'dialog-open'],
  [(el, name) => el.inDialog && CLOSE_NAME.test(name), () => 'dialog-close'],
  [(el, name) => el.inCarousel && CAROUSEL.test(name), () => 'carousel-control'],
  [isToggle, (el) => (el.hasPopup && el.hasPopup !== 'false' ? 'menu-toggle' : 'disclosure')],
];

/** Whether a scenario may click the element, and why. */
export function classifyClick(el: ElementFacts): ClickDecision {
  const refused = REFUSALS.find(([test]) => test(el));
  if (refused) return { allow: false, reason: refused[1](el) };
  const name = fold(el.name);
  const matched = CONTROLS.find(([test]) => test(el, name));
  return matched
    ? { allow: true, control: matched[1](el) }
    : { allow: false, reason: 'not classified as a UI control' };
}
