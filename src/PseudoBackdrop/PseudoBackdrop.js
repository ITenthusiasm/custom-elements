/* eslint no-param-reassign: ["error", { "props": false }] */
/** @typedef {"open" | "closed"} ToggleState */
/** @typedef {"calc(infinity)"} CSSInfinity */
/** @typedef {Extract<FillMode, "forwards" | "backwards" | "both" | "none">} AnimatesAttr */

const attrs = Object.freeze({
  "data-open": "data-open",
  "data-backdrop": "data-backdrop",
  "data-elevates": "data-elevates",
});

class PseudoBackdrop extends HTMLElement {
  #internals = this.attachInternals();
  /** @type {Document | ShadowRoot | null} */ #root = null;

  // TODO|Consider: Using `PseudoBackdrop[]` instead of `number` MIGHT be more reliable (or easier to reason about).
  /**
   * @type {WeakMap<Document | ShadowRoot, number>} Tracks the Root Nodes to which the {@link PseudoBackdrop} has attached
   * its `toggle` event listener. Each root points to the number of {@link PseudoBackdrop} instances registered with it.
   */
  static #registeredRoots = new WeakMap();

  /**
   * @type {WeakMap<Document, PseudoBackdrop[]>} Tracks all of the backdrops which are open in a given {@link Document}.
   * Backdrops are ordered by when they were opened, with the most-recently opened backdrop appearing last in the list.
   *
   * **_Ideally_**, if developers follow the [README guidelines](./README.md), then any given array of Open Backdrops
   * _should_ always have length 1; but developers aren't guaranteed to follow our guidelines.
   */
  static #openBackdrops = new WeakMap();

  /** @type {HTMLElement | null} The element which was `toggled` open to reveal the {@link PseudoBackdrop} */
  #lastPseudoPopover = null;

  /** @type {HTMLElement | null} The element which the `#lastPseudoPopover` wanted to elevate alongside itself */
  #lastElevatedSibling = null;

  static get observedAttributes() {
    return /** @type {const} */ (["autoclose"]);
  }

  constructor() {
    super();
    this.#internals.role = "none";
  }

  /**
   * @param {typeof PseudoBackdrop.observedAttributes[number]} name
   * @param {string | null} oldValue
   * @param {string | null} newValue
   * @returns {void}
   */
  attributeChangedCallback(name, oldValue, newValue) {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Useful for reordering or clarifying intent
    if (name === "autoclose") {
      if ((oldValue == null) === (newValue == null)) return;
      if (this.autoClose && PseudoBackdrop.#openBackdrops.get(this.ownerDocument)?.includes(this))
        this.#registerAutoCloseListeners();
      else if (!this.autoClose) this.#unregisterAutoCloseListeners();

      return; // eslint-disable-line no-useless-return -- I want code in this callback to be easily moved around
    }
  }

  /** "On Mount" for Custom Elements @returns {void} */
  connectedCallback() {
    this.role = "none";
    // NOTE: This is actually `Document | ShadowRoot`, but the TS types for events are incomplete; so we used `Document`.
    this.#root = /** @type {Document} */ (this.getRootNode());
    this.#root.addEventListener("toggle", PseudoBackdrop.#handleDelegatedToggle, true);

    const registeredBackdrops = PseudoBackdrop.#registeredRoots.get(this.#root) ?? 0;
    PseudoBackdrop.#registeredRoots.set(this.#root, registeredBackdrops + 1);
  }

  /** "On Unmount" for Custom Elements @returns {void} */
  disconnectedCallback() {
    // NOTE: See note in `connectedCallback()` about `this.#root`'s/getRootNode()`'s TS type
    const root = /** @type {Document} */ (this.#root);
    const registeredBackdrops = /** @type {number} */ (PseudoBackdrop.#registeredRoots.get(root));
    if (registeredBackdrops > 1) PseudoBackdrop.#registeredRoots.set(root, registeredBackdrops - 1);
    else {
      PseudoBackdrop.#registeredRoots.delete(root);
      root.removeEventListener("toggle", PseudoBackdrop.#handleDelegatedToggle, true);
    }

    if (this.#lastPseudoPopover) PseudoBackdrop.#demote(this);
    this.removeAttribute(attrs["data-open"]);
    this.#root = null;
  }

  /**
   * Registers the event listeners needed to support the backdrop's {@link autoClose} feature.
   *
   * **Should always and only be called _at the moment the backdrop is opened_**
   * (or as needed in the {@link attributeChangedCallback}).
   * @returns {void}
   */
  #registerAutoCloseListeners() {
    this.addEventListener("click", PseudoBackdrop.#handleClick, { passive: true });
    this.ownerDocument.addEventListener("keydown", PseudoBackdrop.#handleKeydown, { passive: true });
  }

  /**
   * Unregisters the event listeners needed to support the backdrop's {@link autoClose} feature.
   *
   * **Should always and only be called _when the backdrop closes_**
   * (or as needed in the {@link attributeChangedCallback}).
   * **Requires the `PseudoBackdrop.#openBackdrops` to be up-to-date.**
   * @returns {void}
   */
  #unregisterAutoCloseListeners() {
    this.removeEventListener("click", PseudoBackdrop.#handleClick);

    if (PseudoBackdrop.#openBackdrops.get(this.ownerDocument)?.some((b) => b.autoClose)) return;
    this.ownerDocument.removeEventListener("keydown", PseudoBackdrop.#handleKeydown);
  }

  /**
   * @param {ToggleEvent} event
   * @returns {void}
   */
  static #handleDelegatedToggle(event) {
    const { newState, oldState } = /** @type {{ newState: ToggleState, oldState: ToggleState }} */ (event);
    if (newState === oldState) return;

    const pseudoPopover = /** @type {HTMLElement} */ (event.target);
    const backdropId = pseudoPopover.getAttribute(attrs["data-backdrop"]);
    const elevatedId = pseudoPopover.getAttribute(attrs["data-elevates"]);
    if (!backdropId) return;

    const root = /** @type {Document | ShadowRoot} */ (pseudoPopover.getRootNode());
    const backdrop = root.getElementById(backdropId);
    const elevated = elevatedId ? root.getElementById(elevatedId) : null;
    if (!(backdrop instanceof PseudoBackdrop)) return;

    if (newState === "open") {
      // If the User rapidly switched to a **different** elevated element, demote the obsolete one first
      const previousPopover = backdrop.#lastPseudoPopover;
      if (previousPopover && previousPopover !== pseudoPopover) PseudoBackdrop.#demote(backdrop);

      backdrop.#lastPseudoPopover = pseudoPopover;
      backdrop.#lastElevatedSibling = elevated;

      // NOTE: A previously-tracked popover means the backdrop is visible, so there's no opening transition to wait for
      if (previousPopover || backdrop.animates === "none" || backdrop.animates === "backwards")
        PseudoBackdrop.#promote(backdrop);
      else backdrop.addEventListener("transitionrun", PseudoBackdrop.#handleTransitionrun, { once: true });
      backdrop.toggleAttribute(attrs["data-open"], true);
    } else {
      if (backdrop.animates === "none" || backdrop.animates === "forwards") PseudoBackdrop.#demote(backdrop);
      else {
        backdrop.addEventListener("transitionend", PseudoBackdrop.#handleTransitionCompletion);
        backdrop.addEventListener("transitioncancel", PseudoBackdrop.#handleTransitionCompletion);
      }

      backdrop.removeAttribute(attrs["data-open"]);
    }
  }

  /**
   * The Event Handler used by the {@link PseudoBackdrop}'s `transitionrun` event when it is **_opened_**.
   * @param {TransitionEvent} event
   * @returns {void}
   */
  static #handleTransitionrun(event) {
    const backdrop = /** @type {PseudoBackdrop} */ (event.target);
    if (!backdrop.getAnimations().length) return;

    PseudoBackdrop.#promote(backdrop);
  }

  /**
   * Promotes the `pseudoPopover` (and the related `elevatedSibling`) associated with the provided {@link backdrop}
   * to a higher Stacking Context by applying a high `z-index` to the elements.
   * @param {PseudoBackdrop} backdrop
   * @returns {void}
   */
  static #promote(backdrop) {
    const pseudoPopover = /** @type {HTMLElement} */ (backdrop.#lastPseudoPopover);
    const elevatedSibling = backdrop.#lastElevatedSibling;

    // Elevate relevant elements
    pseudoPopover.style.zIndex = /** @satisfies {CSSInfinity} */ ("calc(infinity)");
    if (elevatedSibling) elevatedSibling.style.zIndex = /** @satisfies {CSSInfinity} */ ("calc(infinity)");

    // Track open backdrops
    let backdropsInDocument = PseudoBackdrop.#openBackdrops.get(backdrop.ownerDocument);
    if (backdropsInDocument && !backdropsInDocument.includes(backdrop)) backdropsInDocument.push(backdrop);
    else if (!backdropsInDocument) {
      backdropsInDocument = [backdrop];
      PseudoBackdrop.#openBackdrops.set(backdrop.ownerDocument, backdropsInDocument);
    }

    // Register auto-closure if needed
    if (backdrop.autoClose) backdrop.#registerAutoCloseListeners();
  }

  /**
   * The Event Handler used by the {@link PseudoBackdrop}'s `transitionend` and `transitioncancel` events when it is **_closed_**.
   * @param {TransitionEvent} event
   * @returns {void}
   */
  static #handleTransitionCompletion(event) {
    const backdrop = /** @type {PseudoBackdrop} */ (event.target);
    if (backdrop.getAnimations().length) return; // A future animation will resolve `z-index` correctly

    backdrop.removeEventListener("transitionend", PseudoBackdrop.#handleTransitionCompletion);
    backdrop.removeEventListener("transitioncancel", PseudoBackdrop.#handleTransitionCompletion);
    if (backdrop.hasAttribute(attrs["data-open"])) return; // User re-opened the backdrop before it finished animating out
    if (!backdrop.isConnected) return; // `disconnectedCallback()` already demoted the element

    PseudoBackdrop.#demote(backdrop);
  }

  /**
   * Demotes the `pseudoPopover` (and the related `elevatedSibling`) associated with the provided {@link backdrop}
   * by terminating their Stacking Contexts (via `z-index` removal).
   * @param {PseudoBackdrop} backdrop
   * @returns {void}
   */
  static #demote(backdrop) {
    const pseudoPopover = /** @type {HTMLElement} */ (backdrop.#lastPseudoPopover);
    const elevatedSibling = backdrop.#lastElevatedSibling;

    // De-elevate relevant elements
    pseudoPopover.style.zIndex = "";
    if (elevatedSibling) elevatedSibling.style.zIndex = "";
    if (elevatedSibling?.getAttribute("style") === "") elevatedSibling.removeAttribute("style");
    if (pseudoPopover.getAttribute("style") === "") pseudoPopover.removeAttribute("style");

    // Dissociate backdrop from any elevated elements
    backdrop.#lastPseudoPopover = null;
    backdrop.#lastElevatedSibling = null;

    // Untrack backdrop
    const backdropsInDocument = PseudoBackdrop.#openBackdrops.get(backdrop.ownerDocument);
    if (backdropsInDocument) {
      const index = backdropsInDocument.findIndex((b) => b === backdrop);
      if (index >= 0) backdropsInDocument.splice(index, 1);
    }

    // Unregister auto-closure
    backdrop.#unregisterAutoCloseListeners();
  }

  /**
   * Tells the {@link PseudoBackdrop} how it should **_expect_** to be animated. This setting is required
   * to ensure that the backdrop will always modify the `z-index`es of other elements at the right time.
   *
   * - `both` (default): The backdrop should expect to be animated in both directions.
   * - `forwards`: The backdrop should only expect to be animated while opening.
   * - `backwards`: The backdrop should only expect to be animated while closing.
   * - `none`: The backdrop should never expect to be animated.
   * @returns {AnimatesAttr}
   */
  get animates() {
    const attribute = /** @type {AnimatesAttr | null} */ (this.getAttribute("animates"));
    if (attribute === "forwards" || attribute === "backwards" || attribute === "none") return attribute;
    return "both";
  }

  /** @param {AnimatesAttr | null | undefined} value */
  set animates(value) {
    if (value == null) this.removeAttribute("animates");
    else this.setAttribute("animates", value);
  }

  /**
   * Indicates that the backdrop should automatically be closed when it is clicked, or when the `Escape` key is pressed.
   * @returns {boolean}
   */
  get autoClose() {
    return this.hasAttribute("autoclose");
  }

  set autoClose(value) {
    this.toggleAttribute("autoclose", value);
  }

  /**
   * Closes an {@link autoClose} `PseudoBackdrop` when it is clicked.
   * @param {MouseEvent} event
   * @returns {void}
   */
  static #handleClick(event) {
    const backdrop = /** @type {PseudoBackdrop} */ (event.currentTarget);
    if (backdrop.hasAttribute(attrs["data-open"])) backdrop.#toggleClosed();
  }

  /**
   * Closes the most-recently opened `PseudoBackdrop` when `Escape` is pressed if it supports {@link autoClose}-ing.
   * @param {KeyboardEvent} event
   * @returns {void}
   */
  static #handleKeydown(event) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const ownerDocument = /** @type {Document} */ (event.currentTarget);

    const backdrops = /** @type {PseudoBackdrop[]} */ (PseudoBackdrop.#openBackdrops.get(ownerDocument));
    const lastOpenedBackdrop = backdrops.at(-1);
    if (!lastOpenedBackdrop?.autoClose) return;
    if (lastOpenedBackdrop.hasAttribute(attrs["data-open"])) lastOpenedBackdrop.#toggleClosed();
  }

  /**
   * Attempts to close the backdrop's currently-owning "Pseudo Popover" natively.
   * Otherwise, forcefully dispatches a closing `toggle` event on it.
   *
   * **WARNING**: This method should **_only_** be called from the {@link PseudoBackdrop}'s `autoclose` event listeners.
   * @returns {void}
   */
  #toggleClosed() {
    const popover = /** @type {HTMLElement} */ (this.#lastPseudoPopover);

    // Let browsers handle native `popover`s
    if (Object.hasOwn(HTMLElement.prototype, "popover") && popover.popover) return;

    // Let browsers handle `<dialog>` light dismissal when possible, and ignore modals
    if (popover instanceof HTMLDialogElement) {
      if (popover.matches(":modal")) return;
      if (Object.hasOwn(HTMLDialogElement.prototype, "closedBy") && popover.closedBy === "any") return;

      return typeof popover.requestClose === "function" ? popover.requestClose() : popover.close();
    }

    const toggleState = /** @satisfies {Record<string, ToggleState>} */ ({ newState: "closed", oldState: "open" });
    popover.dispatchEvent(new ToggleEvent("toggle", toggleState));
  }
}

export default PseudoBackdrop;
