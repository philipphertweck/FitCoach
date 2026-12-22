import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      {/* No images: a remote image in AI text could leak data to whoever hosts it. */}
      <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]}>
        {children}
      </ReactMarkdown>
    </div>
  )
}
