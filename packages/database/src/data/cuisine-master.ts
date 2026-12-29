/**
 * The airport cuisine master: the list the team picks from when entering a cafe (source: the
 * iZhinga Airport Cuisine Master sheet). Codes never change; names can be corrected later in the
 * database without touching any cafe, because a cafe stores the code.
 */
export const CUISINE_MASTER: ReadonlyArray<{
  code: string;
  name: string;
  group: 'Indian' | 'International';
}> = [
  { code: 'CUI001', name: 'Indian', group: 'Indian' },
  { code: 'CUI002', name: 'North Indian', group: 'Indian' },
  { code: 'CUI003', name: 'South Indian', group: 'Indian' },
  { code: 'CUI004', name: 'Punjabi', group: 'Indian' },
  { code: 'CUI005', name: 'Amritsari', group: 'Indian' },
  { code: 'CUI006', name: 'Mughlai', group: 'Indian' },
  { code: 'CUI007', name: 'Awadhi', group: 'Indian' },
  { code: 'CUI008', name: 'Hyderabadi', group: 'Indian' },
  { code: 'CUI009', name: 'Rajasthani', group: 'Indian' },
  { code: 'CUI010', name: 'Gujarati', group: 'Indian' },
  { code: 'CUI011', name: 'Maharashtrian', group: 'Indian' },
  { code: 'CUI012', name: 'Bengali', group: 'Indian' },
  { code: 'CUI013', name: 'Goan', group: 'Indian' },
  { code: 'CUI014', name: 'Kashmiri', group: 'Indian' },
  { code: 'CUI015', name: 'Kerala', group: 'Indian' },
  { code: 'CUI016', name: 'Karnataka', group: 'Indian' },
  { code: 'CUI017', name: 'Tamil', group: 'Indian' },
  { code: 'CUI018', name: 'Andhra', group: 'Indian' },
  { code: 'CUI019', name: 'Telangana', group: 'Indian' },
  { code: 'CUI020', name: 'Assamese', group: 'Indian' },
  { code: 'CUI021', name: 'North Eastern Indian', group: 'Indian' },
  { code: 'CUI022', name: 'Bihari', group: 'Indian' },
  { code: 'CUI023', name: 'Odia', group: 'Indian' },
  { code: 'CUI024', name: 'Himalayan', group: 'Indian' },
  { code: 'CUI025', name: 'Chinese', group: 'International' },
  { code: 'CUI026', name: 'Indo-Chinese', group: 'International' },
  { code: 'CUI027', name: 'Pan-Asian', group: 'International' },
  { code: 'CUI028', name: 'Thai', group: 'International' },
  { code: 'CUI029', name: 'Japanese', group: 'International' },
  { code: 'CUI030', name: 'Korean', group: 'International' },
  { code: 'CUI031', name: 'Vietnamese', group: 'International' },
  { code: 'CUI032', name: 'Tibetan', group: 'International' },
  { code: 'CUI033', name: 'Italian', group: 'International' },
  { code: 'CUI034', name: 'French', group: 'International' },
  { code: 'CUI035', name: 'American', group: 'International' },
  { code: 'CUI036', name: 'Mexican', group: 'International' },
  { code: 'CUI037', name: 'Lebanese', group: 'International' },
  { code: 'CUI038', name: 'Turkish', group: 'International' },
  { code: 'CUI039', name: 'Arabian', group: 'International' },
  { code: 'CUI040', name: 'Middle Eastern', group: 'International' },
  { code: 'CUI041', name: 'Mediterranean', group: 'International' },
  { code: 'CUI042', name: 'Greek', group: 'International' },
  { code: 'CUI043', name: 'Continental', group: 'International' },
  { code: 'CUI044', name: 'Fusion', group: 'International' },
  { code: 'CUI045', name: 'Multi-Cuisine', group: 'International' },
];
