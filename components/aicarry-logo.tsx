import { cn } from "@/lib/utils"
import Image from "next/image"

export function AicarryLogo({ className, mark = false }: { className?: string; mark?: boolean }) {
  const name = mark ? "mark" : "wordmark"
  const dimensions = mark ? { width: 291, height: 322 } : { width: 1726, height: 470 }
  return (
    <span className={cn("inline-flex items-center", className)} aria-label="aicarry">
      <Image className="block h-full w-auto light:hidden" src={`/brand/${name}-white.svg`} alt="aicarry" priority {...dimensions} />
      <Image className="hidden h-full w-auto light:block" src={`/brand/${name}-black.svg`} alt="" priority {...dimensions} />
    </span>
  )
}
