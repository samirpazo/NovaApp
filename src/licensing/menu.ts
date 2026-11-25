import type { SecOption } from '@/contracts/security/SecOption';

/** Conserva destinos licenciados y solo los ancestros necesarios para navegar. */
export function filterLicensedMobileOptions(
  options: SecOption[],
  codes: string[],
): SecOption[] {
  const allowed = new Set(codes);
  const visit = (items: SecOption[]): SecOption[] =>
    items.flatMap((item) => {
      const children = visit(item.Children);
      if (
        children.length ||
        (item.TypeOption === 2 && allowed.has(item.OptCode))
      )
        return [{ ...item, Children: children }];
      return [];
    });
  return visit(options);
}
