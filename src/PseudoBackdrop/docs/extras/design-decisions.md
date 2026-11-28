# Design Decisions

This file documents the key design decisions that were made for the [`PseudoBackdrop`](../../PseudoBackdrop.js) Web Component. It is distinct from the [`architecture.md`](./architecture.md) document because that document focuses on explaining the overall behavior and requirements for the component, but intentionally _avoids_ diving deep into implementation details unless necessary.

By contrast, this file describes all the major design decisions surrounding the _implementation details_ of the `PseudoBackdrop` component. Documenting these decisions will ensure that future developers (including myself) can understand _which_ decisions/tradeoffs were made and _why_. This protects developers from introducing bugs/regressions into the library (and consequently, other people's applications).

**_All Design Decisions should be dated and listed below in DESCENDING order._** This allows readers to see the latest design decisions first, and it makes it easier to see when a later decision _overrode_ a previous one.

## 2026-10-27

### Explaining the Deeply-Intentional Implementation Details of the `PseudoBackdrop`'s `autoclose` Feature

The justification for supporting [light dismissal](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using#auto_state_and_light_dismiss) (or "Auto Closure") in the `PseudoBackdrop` component is [discussed](./architecture.md#3-the-pseudobackdrop-should-make-light-dismissal-easy) in the Architecture Document. You can revisit that document for a refresher. For the more-complex _implementation details_ of this feature, keep reading.

#### WHAT (Is the Behavior)?

Light dismissal involves closing a popover when anything outside its content is clicked, or when the `Escape` key is pressed (even if focus does not reside within the popover). This is the behavior that the `PseudoBackdrop`'s auto-closing feature seeks to replicate.

##### Implementing the Click Behavior

Since the backdrop is elevated (when opened) to be directly underneath the owning Popover and its Elevated Sibling, it is sufficient to conclude that clicking the `PseudoBackdrop` is the reliable way to detect when the user has clicked outside the elevated content. Therefore, we have the following:

```js
class PseudoBackdrop {
  static #handleClick(event) {
    const backdrop = /** @type {PseudoBackdrop} */ (event.currentTarget);
    if (backdrop.hasAttribute(attrs["data-open"])) backdrop.#toggleClosed();
  }
}
```

Some things to call out...

**First, you'll notice that we have no `event.defaultPrevented` check here.** From some personal testing in the MDN Playground (and from some brief Googling as well), we discovered that Mouse-initiated Light Dismissal **_is not_** cancelable when using the Popover API. This means `event.preventDefault()` does nothing when users click outside the Popover. (However, `event.preventDefault()` _will_ prevent Light Dismissal when `Escape` is pressed.) Additionally, popovers (including `<dialog popover>`s) **_do not_** dispatch [`cancel`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/cancel_event) events like the native `<dialog>`. We also learned from [MDN](https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/beforetoggle_event) that the `beforetoggle` event is only cancelable during opening phases, _not_ during closing phases.

All of these behaviors are likely put in place for User Experience purposes, and to prevent Ad-related abuses from malicious actors. Thus, to preserve that User Experience, and to implement a `PseudoBackdrop` whose behaviors _reflect_/_emulate_ a native popover's, we don't bother checking `event.defaultPrevented` here either.

**Second, the auto-closing handler _should not run_ if the user has already initiated closure.** If a `PseudoBackdrop` has a long-running animation, then it's possible for a user to click the backdrop multiple times before it finishes its exit animation. In that case, we **_should not_** re-attempt auto closure. Instead, we should exit early. This is the purpose of the `data-open` check.

> NOTE: We will discuss the implementation of `PseudoBackdrop.#toggleClosed()` later.

##### Implementing the Keyboard Behavior

The implementation for keyboard-based auto closure is a bit trickier for two reasons:

1. **The `PseudoBackdrop` must be auto-closed by `Escape` even if it doesn't have `:focus-within`.** This effectively requires us to listen for `keydown` events at the `Document` level.
2. **Multiple `PseudoBackdrop`s might be open at the same time.** Ideally, this shouldn't happen if developers follow the guidelines spelled out in our [`README`](../../README.md). However, it's possible that a developer might do this stubbornly or even _accidentally_. In such cases, we don't want their application to be a broken, error-throwing mess. So we should support this use case; but **supporting this use case alongside the previous one requires the `PseudoBackdrop` to track an instance-independent (i.e., `static`) list of open backdrops on a _per `Document` basis_** (in case `<iframe>`s are present). And to keep the UX intuitive (e.g., when comparing with `<dialog>`s), **the _most recently opened_ `PseudoBackdrop` is always the one which should be closed by the `Escape` key**.

When we combine these requirements, we end up with the following `Document`-level event listener:

```js
class PseudoBackdrop {
  /** @type {WeakMap<Document, PseudoBackdrop[]>} Tracks all of the backdrops which are open in a given {@link Document}. */
  static #openBackdrops = new WeakMap();

  static #handleKeydown(event) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const ownerDocument = /** @type {Document} */ (event.currentTarget);

    const backdrops = /** @type {PseudoBackdrop[]} */ (PseudoBackdrop.#openBackdrops.get(ownerDocument));
    const lastOpenedBackdrop = backdrops.at(-1);
    if (!lastOpenedBackdrop?.autoClose) return;
    if (lastOpenedBackdrop.hasAttribute(attrs["data-open"])) lastOpenedBackdrop.#toggleClosed();
  }
}
```

Since the event listener is attached at the `Document` level, `event.currentTarget` is an instance of `Document`. Using that document reference, we can access the list of all backdrops which are _currently_ open _in that document_ via `PseudoBackdrop.#openBackdrops`. And from that list, we can grab the backdrop which was _opened last_. If that backdrop is already closed (e.g., if the closing animation hasn't finished yet), or if it doesn't support auto-closure, then we do nothing. Otherwise, we call `PseudoBackdrop.#toggleClosed()`.

Note that each list of backdrops stored in `PseudoBackdrop.#openBackdrops` is only updated as backdrops are opened/closed. In other words, a backdrop is _only_ added to a list when `PseudoBackdrop.#promote()` is called with it, and a backdrop is _only_ removed from that list when `PseudoBackdrop.#demote()` is called with it.

Also note that _all_ opened backdrops are added to `#openBackdrops`, not just the auto-closing ones. This is necessary to ensure that all backdrops are closed in the correct order. For example, if a regular backdrop is opened, then an auto-closable backdrop, then another regular backdrop, then the most-recently opened backdrop _does not_ support auto-closure and should be _skipped_ if the `Escape` key is pressed. However, once that backdrop is closed, the auto-closable backdrop is next in line for closure. `Escape` should then close it.

If we instead chose to track _only_ auto-closing backdrops in `#openBackdrops`, then the auto-closable backdrop in our example would close _before_ the last opened backdrop, which would be confusing and incorrect behavior. This is also what makes the `backdrop.autoClose` gate important.

Since the `handleKeydown` listener isn't expected to be registered/executed unless there are open backdrops in the owning document, `PseudoBackdrop.#openBackdrops` is always cast to its non-nullish form in the listener's body.

Because we can't tell if a backdrop is open before we have physical access to it, we sadly cannot early-return on `Element.hasAttribute("data-open")`; we have to do that check at the very end. However, we _can_ tell at the very beginning whether or not the user has pressed `Escape`; so we only take action if that key was pressed. We also _refuse_ to take action if the `keydown` event was canceled, matching the behavior of native Popovers and `<dialog>`s.

One last thing to note: `PseudoBackdrop.#openBackdrops` is a [`WeakMap`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap). This allows for a list of backdrops to be deleted automatically if their [`ownerDocument`](https://developer.mozilla.org/en-US/docs/Web/API/Node/ownerDocument) has been garbage collected. (This is possible, for example, if `<iframe>`s are used on the page and removed later.)

##### Implementing `PseudoBackdrop.#toggleClosed()`

Here, it will be simplest to provide the implementation of `PseudoBackdrop.#toggleClosed()` first, then give the explanation on how the method works:

```js
class PseudoBackdrop {
  #toggleClosed() {
    const popover = this.#lastPseudoPopover;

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
```

> NOTE: Inspecting an `HTMLElement`'s prototype gives us a _greater_ signal as to whether or not a feature is available in a browser. For example, if `popover` is a property on an element, but not on `HTMLElement.prototype`, then the feature is not available in the browser and likely has not been polyfilled.

As [required](./architecture.md#3-the-pseudobackdrop-should-make-light-dismissal-easy) by the Architecture Document, the method leaves native Popovers alone: Native Popovers are light-dismissed by default unless they're manual; and if they're manual, the backdrop _should not_ interfere by re-imposing light-dismissing behavior.

A `<dialog>` can also be light-dismissed [if its `closedby` attribute is set to `any`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/closedBy#any), so the method leaves those `<dialog>`s alone since the browser will take care of them. But all other `<dialog>`s are programmatically closed so that developers can emulate light dismissal behavior in older browsers. However, modal `<dialog>`s are ignored since supporting them doesn't make sense, as discussed in the Architecture Document.

When the `PseudoBackdrop` emulates light dismissal for a non-modal `<dialog>`, it will prefer [`HTMLDialogElement.requestClose()`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/requestClose) when available, and fallback to [`HTMLDialogElement.close()`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/close) otherwise. This enables developers to `cancel` the `<dialog>`'s closure if desired. As long as the `<dialog>` is _not_ a modal _nor_ a native Popover, this is perfectly acceptable behavior: It ensures that the `PseudoBackdrop` adopts the behavior of the element which it elevates (i.e., zero `cancel` support for Popovers, and proper `cancel` support for native `<dialog>`s), and it gives developers the greatest number of options for building their applications.

Elements which _aren't_ native Popovers _or_ `<dialog>`s cannot naturally be light-dismissed by browsers. These must be manually dismissed by the `PseudoBackdrop` by dispatching a _closing_ `toggle` event directly on the "Popover-Like" element. This dispatched event will cause the backdrop's `toggle` event listener to call `PseudoBackdrop.#demote()` with itself, closing itself in the process. This may seem unnecessarily redundant, but it ensures that we can funnel **_all_** closing behavior through one channel (`toggle` events &rarr; `PseudoBackdrop.#demote()`), and it gives consumers a **_reliable_** signal which they can use to do things like set `button.ariaExpanded = "false"`.

The last thing that is important to note here is that this method intentionally **_does not_** unregister any event listeners when it finishes. There are two reasons for this:

1. Conceptually speaking, we can only _guarantee_ that it is correct/safe to remove the auto-close event listeners when the backdrop has finished exiting. **And only `PseudoBackdrop.#demote()` knows when this happens.**
2. Practically speaking, supporting `HTMLDialogElement.requestClose()` would become **_very_** difficult to do if `#toggleClosed()` attempted to do anything else besides trigger `ToggleEvent`s on the owning Popover-Like element. This is because introducing additional logic would require us to listen for any `cancel` events which are `event.defaultPrevented` so that we could avoid running said logic when the developer asks. The only logic which doesn't complicate the method is dispatching `ToggleEvent`s; but that's because the responsibility for dispatching `ToggleEvent`s is delegated entirely to the browser for `<dialog>`s, and the browser is _guaranteed_ to handle that logic correctly (including `cancel` events). But the moment `#toggleClosed()` tries to do _anything else_ besides dispatch `ToggleEvent`s, supporting `HTMLDialogElement.requestClose()` requires us to set up a `cancel` event listener which runs its logic (and thus triggers other logic) _exactly_ at the right time. That introduces way more complexity than it's worth, so we've intentionally restricted `#toggleClosed()`'s responsibility to dispatching `ToggleEvent`s &mdash; hence its name.

#### WHEN (Is Auto-Closure Turned On/Off)?

Obviously, auto-closure happens when a user clicks the backdrop or presses the `Escape` key, as described earlier. But when is this behavior actually _enabled_/_disabled_?

Simply put, the behavior is enabled and disabled as needed. If a `PseudoBackdrop` with the `autoclose` attribute is opened (or an already-open backdrop acquires the attribute), then its auto-closing event listeners are attached. If an open `PseudoBackdrop` with the `autoclose` attribute is closed (or if its `autoclose` attribute is removed), then the auto-closing event listeners are removed. In practice, since only `PseudoBackdrop.#promote()` knows when a backdrop has _truly_ opened and only `PseudoBackdrop.#demote()` knows when a backdrop has _truly_ closed, these methods (in conjunction with [`attributeChangedCallback`](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_custom_elements#custom_element_lifecycle_callbacks)) are the ones which are _solely_ responsible for (un)registering the auto-closing event listeners.

There's some nuance here, however. The above is true for the auto-closing _`click`_ event listener: It is attached and removed when `#promote()` and `#demote()` are called respectively (and in response to `autoclose` attribute updates). But the auto-closing `keydown` event listener is different since it cares about how many backdrops are open in a given `Document`. Thus, the `keydown` listener is attached the moment _any_ auto-closing backdrop is opened. (Practically speaking, this means it's registered alongside the `click` listener, but at a `Document` level instead of an individual `PseudoBackdrop` level.) And similarly, it is removed when _all_ auto-closing backdrops are closed.

It's worth noting that the `disconnectedCallback()` does not need to unregister the auto-close event listeners for a `PseudoBackdrop` which is abruptly removed from the DOM since the lifecycle callback executes `#demote()`, which removes the auto-closing event listeners as needed.

_Today_ (2026-10-27), the logic looks like this (methods ordered differently from actual implementation):

```js
class PseudoBackdrop {
  static #promote(backdrop) {
    // ...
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

  #registerAutoCloseListeners() {
    this.addEventListener("click", PseudoBackdrop.#handleClick, { passive: true });
    this.ownerDocument.addEventListener("keydown", PseudoBackdrop.#handleKeydown, { passive: true });
  }

  static #demote(backdrop) {
    // ...
    // Untrack backdrop
    const backdropsInDocument = PseudoBackdrop.#openBackdrops.get(backdrop.ownerDocument);
    if (backdropsInDocument) {
      const index = backdropsInDocument.findIndex((b) => b === backdrop);
      if (index >= 0) backdropsInDocument.splice(index, 1);
    }

    // Unregister auto-closure
    backdrop.#unregisterAutoCloseListeners();
  }

  #unregisterAutoCloseListeners() {
    this.removeEventListener("click", PseudoBackdrop.#handleClick);

    if (PseudoBackdrop.#openBackdrops.get(this.ownerDocument)?.some((b) => b.autoClose)) return;
    this.ownerDocument.removeEventListener("keydown", PseudoBackdrop.#handleKeydown);
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (name === "autoclose") {
      if ((oldValue == null) === (newValue == null)) return;
      if (this.autoClose && PseudoBackdrop.#openBackdrops.get(this.ownerDocument)?.includes(this))
        this.#registerAutoCloseListeners();
      else if (!this.autoClose) this.#unregisterAutoCloseListeners();

      return;
    }
  }
}
```

The implementation is provided above mainly so that we can call out the following constraints:

1. The auto-close listeners **_must_** be added/removed **_after `PseudoBackdrop.#openBackdrops` is brought up-to-date_**. An accurate list of open backdrops is the only way the component knows when to (un)register the `keydown` event listener; so it must be accurate before listeners are (un)registered.
2. Attaching listeners to a backdrop which acquires the `autoclose` attribute doesn't make sense unless the backdrop is already open. This is because auto-closable backdrops automatically register their auto-closing listeners the moment they open; so the `attributeChangedCallback()` is only needed to handle cases where that step was "missed" because the `autoclose` attribute was added late. (In this method, the most reliable view into the currently-open backdrops is found in `#openBackdrops`, not in the `data-open` attribute.) Of course, when the `autoclose` attribute is removed, it's safe to remove the event listeners regardless of the backdrop's open state.

#### Other General Constraints

In general, we believe that the component is easier to reason about if we consider the `PseudoBackdrop`'s behaviors to be experiences which occur when the component is opened or closed. This means the component's important behaviors _must_ happen within `PseudoBackdrop.#promote()` and `PseudoBackdrop.#demote()`, and that the `toggle` event listener _must_ take _sole_ responsibility for when these methods are called.[^1]

[^1]: The only time `PseudoBackdrop.#demote()` is called _outside_ of the `toggle` event listener is in the `disconnectedCallback()`, and that is [reasonably] out of necessity _only_. (It is also sufficiently easy to justify and reason about.)

The decisions we made with respect to this feature (and others) seek to fall in line with this constraint. This is why (un)registration of the light dismiss feature is triggered exclusively by `PseudoBackdrop.#promote()` and `PseudoBackdrop.#demote()` (along with the `attributeChangedCallback()`). This is also why the `PseudoBackdrop.#openBackdrops` array is exclusively managed by those 2 methods. Conceptually, this makes the most sense as well.
