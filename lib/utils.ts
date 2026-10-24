export { cn } from "cn"

/**
 * form.requestSubmit() with a fallback for Safari < 16 (iOS 15), which lacks it
 * (GETHIRED-A). Clicking a submit button fires the same submit event, with the
 * button as submitter so its name/value and formAction still apply.
 */
export function submitForm(form: HTMLFormElement, submitter?: HTMLButtonElement | null) {
  if (typeof form.requestSubmit === "function") return form.requestSubmit(submitter ?? undefined)
  if (submitter) return submitter.click()
  const b = document.createElement("button")
  b.type = "submit"
  b.hidden = true
  form.appendChild(b)
  b.click()
  b.remove()
}
