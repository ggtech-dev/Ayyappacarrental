// Renders a Terms & Conditions version: numbered / short first lines become headings.
export function TermsText({ terms }) {
  return (
    <div className="terms-text">
      {terms.content.split(/\n{2,}/).map((para, i) => {
        const [first, ...rest] = para.split('\n');
        const isHeading = /^\d+[.)]\s/.test(first) || (first.length < 70 && rest.length > 0);
        return (
          <div key={i} style={{ marginBottom: 14 }}>
            {isHeading ? <><strong>{first}</strong>{rest.length > 0 && <div>{rest.join('\n')}</div>}</> : para}
          </div>
        );
      })}
    </div>
  );
}
