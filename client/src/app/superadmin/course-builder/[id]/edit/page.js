import EditCourseBuilder from '../../../../../Components/SuperAdmin/Courses/EditCourseBuilder';

export const metadata = { title: 'Edit · Course Builder' };
export default async function CourseBuilderEditPage({ params }) {
  const { id } = await params;
  return <EditCourseBuilder editId={id} />;
}
