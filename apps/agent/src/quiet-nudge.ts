// After a tool answers, the model's reply to its result sometimes comes back empty: the caller then hears nothing until
// the silence reminder. Moved from the collection steps (LIN-964 removed them); the text is unchanged.

/** How long the assistant may stay quiet after a tool before it is asked to go on. */
export const QUIET_AFTER_TOOL_MS = 3000

type Quiet = { agentState: string; userState: string; generateReply(options: { instructions: string }): unknown }

/**
 * If the assistant is still only listening QUIET_AFTER_TOOL_MS after a tool answered and the caller is not talking, it
 * is asked once to go on.
 */
export function nudgeIfQuiet(session: Quiet, waitMs = QUIET_AFTER_TOOL_MS) {
  setTimeout(() => {
    if (session.agentState !== 'listening' || session.userState === 'speaking') return
    // The call may have ended meanwhile: a closing session throws, and a throw in a timer would end the whole job
    // before the call is finished (no summary, the call left live).
    try {
      session.generateReply({
        // i18n-ignore: text the assistant reads (rule 11), unchanged
        instructions: 'Go on with the call: answer what the caller asked or wanted, or ask for what you still need.',
      })
    } catch {}
  }, waitMs).unref?.()
}
