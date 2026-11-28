export interface SupportTeamMember {
  id: number;
  name_th: string;
  name_en: string;
  role_th: string;
  role_en: string;
  profile_image: string;
  /** ลำดับการแสดงผล (น้อย = อยู่บน) */
  sort_order?: number;
}
