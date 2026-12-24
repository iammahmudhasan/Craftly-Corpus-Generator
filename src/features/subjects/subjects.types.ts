export interface SubjectPerson {
  id: string;
  name: string | null;
}

export interface Subject {
  key: string;
  name: string;
  name_bn: string;
  covers: string;
  people: SubjectPerson[];
  /** Archives uploaded while their uploader had this subject. */
  archives: number;
}

export interface SubjectBoard {
  mine: string | null;
  can_assign: boolean;
  subjects: Subject[];
  /** People who upload and have no subject; only for those who run the workspace. */
  waiting: SubjectPerson[] | null;
}
