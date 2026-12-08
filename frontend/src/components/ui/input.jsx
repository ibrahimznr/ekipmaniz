import * as React from "react"

import { cn } from "@/lib/utils"

// Mobil klavye: sayı alanlarında ondalıklı sayı klavyesi, telefon alanlarında tuş takımı.
// Çağıran açıkça inputMode verirse o kullanılır.
const TELEFON_ADI = /(telefon|phone|gsm|cep)/i
const varsayilanInputMode = (type, props) => {
  if (props.inputMode) return props.inputMode
  if (type === "number") return "decimal"
  if (type === "tel") return "tel"
  if ((!type || type === "text") && TELEFON_ADI.test(`${props.name || ""} ${props.id || ""}`)) return "tel"
  return undefined
}

const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      inputMode={varsayilanInputMode(type, props)}
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />
  );
})
Input.displayName = "Input"

export { Input }
