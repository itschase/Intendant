type SearchableDestination = { id: string; name: string; categoryName?: string; detail?: string };

export function destinationMatcher(raw: string, options: { server?: boolean; partialId?: boolean } = {}) {
  const query = raw.normalize('NFKC').trim().toLowerCase();
  const exactId = /^\d{17,20}$/.exec(query)?.[0] ?? (options.server ? undefined :
    (/^<#(\d{17,20})>$/.exec(query)?.[1] ??
      /^https:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\/\d{17,20}\/(\d{17,20})(?:\/\d{17,20})?\/?$/.exec(query)?.[1]));
  if (exactId) return (choice: SearchableDestination) => choice.id === exactId;
  const terms = query.split(/\s+/).map(term=>options.server?term:term.replace(/^#/, '')).filter(Boolean);
  if (!terms.length) return () => true;
  return (choice: SearchableDestination) => {
    const text = [choice.name,choice.categoryName,choice.detail].filter(Boolean).join(' ').normalize('NFKC').toLowerCase();
    return terms.every(term=>text.includes(term) || (options.partialId && /^\d+$/.test(term) && choice.id.includes(term)));
  };
}
