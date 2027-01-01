/** Whether they went on to a dialog. WebKit focuses the dialog itself when a place without controls is touched. */
export const inDialog = () => document.activeElement?.closest('[role="dialog"]') != null
