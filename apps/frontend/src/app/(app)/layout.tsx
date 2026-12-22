import { Nav } from "@/components/nav"

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <Nav />
      {/* :where keeps these defaults weak, so that a page can set its own width. */}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-6 md:px-6 md:pb-10 md:pt-24 [:where(&>*)]:mx-auto [:where(&>*)]:w-full [:where(&>*)]:max-w-[640px] lg:[:where(&>*)]:max-w-[1180px]">
        {children}
      </main>
    </div>
  )
}
