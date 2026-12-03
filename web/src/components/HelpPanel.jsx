import FloatingDialog from "../floating-dialog/FloatingDialog";


// The shared HelpDialog is modal; the final shell's floating Help is not.
// Keep its content and the pinned floating panel, opting into non-modal behavior.
export default function HelpPanel({ isOpen, onClose, sections, docsUrl }) {
  return <FloatingDialog isOpen={isOpen} onClose={onClose} noBackdrop title="Help" ariaLabel="Help"
    defaultWidth={480} defaultHeight={null} placement="right" storageKey="help-dialog" singletonKey="help-dialog"
    footer={<div className="help-footer"><span><a href={docsUrl}>{docsUrl}</a></span><button type="button" onClick={onClose}>Close</button></div>}
    testId="help-dialog">
    {sections.map((section) => <section key={section.heading}><h2>{section.heading}</h2>{Array.isArray(section.body)
      ? section.body.map((paragraph, index) => <p key={index}>{paragraph}</p>) : <p>{section.body}</p>}</section>)}
  </FloatingDialog>;
}
