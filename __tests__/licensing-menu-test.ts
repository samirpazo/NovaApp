import { SecOptionSchema } from '@/contracts/security/SecOption';
import { filterLicensedMobileOptions } from '@/licensing/menu';

it('conserva únicamente el menú contratado y sus ancestros sin mutar la caché', () => {
  const root = SecOptionSchema.parse({
    OptID: 1,
    TypeOption: 1,
    OptCode: 'GROUP',
    OptIsMobile: true,
    OptOrder: 1,
    Children: [
      {
        OptID: 2,
        TypeOption: 2,
        OptCode: 'OAG_TECHNICAL_VISIT',
        OptIsMobile: true,
        OptOrder: 1,
      },
      {
        OptID: 3,
        TypeOption: 2,
        OptCode: 'OTHER_OPTION',
        OptIsMobile: true,
        OptOrder: 2,
      },
    ],
  });
  const filtered = filterLicensedMobileOptions([root], ['OAG_TECHNICAL_VISIT']);
  expect(filtered[0].Children.map((item) => item.OptID)).toEqual([2]);
  expect(root.Children).toHaveLength(2);
  expect(filterLicensedMobileOptions([root], [])).toEqual([]);
});
