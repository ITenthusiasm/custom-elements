# Won't Fix AI Triage

I never thought I'd have to create something like this given that we already have a [_Won't Fix_](./wont-fix.md) Document with its own [_Won't Fix: Caught by AI_](./wont-fix.md#caught-by-ai) Section... but here we are. This document is distinct from the _Won't Fix_ Document in that it **_exclusively_** contains issues raised by AI that we've intentionally chosen **_not_** to triage at all (yet). This means we haven't taken the time to evaluate whether the problem is worth documenting as something that we _intentionally_ won't fix at the present time; and we haven't taken the time to fix the issue or evaluate if it's worth fixing either. Only these kinds of items &mdash; i.e., untriaged AI items &mdash; should go in this document, and nothing else.

One of the most incredible things about AI is that it will scrutinize your code to find some of the sneakiest bugs/gotchas in your code. However, this incredible feature is also a brutal curse. Although _some_ sneaky bugs/gotchas are worth fixing (or documenting as won't/can't fix), others are not. Or, if they are "eventually" worthwhile, they may not be deemed _immediately_ worthwhile when you are pushing against deadlines for other more important work.

If, practically speaking, a user will _never_ encounter a certain kind of bug in your application (because your application code intentionally makes it impossible), then there's no pressing need to resolve the bug. Instead, you should focus on shipping features. Sometimes this logic is playing with fire, but in many circumstances it legitimately holds.

When it comes to the `PseudoBackdrop` component &mdash; which is itself a **_niche_**, **_internal_** component for our own uses that we **_happen_** to let the public have insight into &mdash; we don't have a lot of motivation to remove all of the rough edges... because **_we_** are fine with the rough edges internally (for now) and only resolve them when necessary (as shown by the added [`autoclose` feature](./design-decisions.md#explaining-the-deeply-intentional-implementation-details-of-the-pseudobackdrops-autoclose-feature).) We don't want to spend weeks-to-months resolving unlikely edge cases when we can be shipping real product features.

So... Below is a list of Claude Code Chats that you can _visit_ to see some niche issues to address. However, as of 2026-11-04, none of these matters are problems for our internal application's maintainability, robustness, or UX; so we aren't addressing them. And due to our time constraints, we aren't even triaging them as "Won't Fix" vs. "Will Fix + Test". We'll simply put the chats below, and we'll _briefly_ mention some things we declined with _brief_ (and incomplete) reasoning. The hope is that the incomplete reasoning will jog our memory on why we declined to address these matters.

## `pseudo-backdrop-auto-close-review-1` and `pseudo-backdrop-auto-close-review-2`

As you can tell, the two chats were related to the same topic. Both chats reviewed the `PseudoBackdrop`'s code and surfaced things that we did not consider worth fixing due to deadlines and nicheness. We'll focus on the 2nd chat because its context window / chat history are smaller (if you want to resume it).

### 1&rpar; Pressing Escape once can close two things (medium)

TLDR; If a `PseudoBackdrop` is opened _inside_ a native Popover or `<dialog>`, then `Escape` will cause _both_ the Popover/`<dialog>` _and_ the `PseudoBackdrop` instance to close. There are two reasons we aren't concerned about this:

1&rpar; User Experiences that do things like nest `<dialog>`s are already **_highly_** discouraged. Practically speaking, opening a `PseudoBackdrop` inside a `<dialog>` is like opening a `<dialog>` within a `<dialog>` (etc.). Since this is already-discouraged behavior, we aren't concerned about what happens when developers do what they've been told not to do.

2&rpar; Claude Code's solution to this problem was calling `event.preventDefault()`. This is **_incredibly_** risky because it's hard to discern/predict how a developer may respond to `event.preventDefault()` in higher up event listeners. This approach seems too invasive/heavy-handed for us. Not worth it.

### 2&rpar; A second closing `toggle` crashes

We've already warned against dispatching redundantly-closing `toggle` events in the [`README`](../../README.md). If developers _legitimately_ run into this issue in a way that _they_ can't solve (because they rely on _external_ factors that they _can't_ change), then we're open to resolving that problem. But for that scenario to happen, a developer would have to push through all the warnings about the component being internal in the `README`, comprehend the mildly-complex documentation, and then proceed to _heavily_ integrate the component in their own application despite the risks. That's unlikely to happen anytime soon, which means no one will be cutting their fingers on this anytime soon.

Separately, we personally find it valuable for the code to throw when closing `toggle` events are dispatched redundantly. This is because such events indicate to us that _something else_ is wrong in our application code and should be fixed. Fixing the jank code will likely improve performance/maintainability/readability while also removing the bug/error altogether. So for personal reasons, the error path is desirable. That doesn't make our decision right; but there isn't motivation to consider an alternative since only we are using the component at the moment.

### 3&rpar; Lower-priority issues

We won't dive into every single detail. But basically, problems are documented where weird things can happen if multiple backdrops are open at the same time, or if `autoclose` backdrops are moved between different documents while open. There's also a suggestion to remove an unneeded null-check. Then there were some suggestions for documentation updates that [probably] have to do with different perceptions of how things are worded. None of these are urgent or worth pulling extra development time away from our other work.
