export interface RobotStop {
  part: string | null;
  label: string;
  title: string;
  body: string;
  spec?: string;
  tone?: 'green';
  focus?: string;
  yaw: number;
  distance: number;
}

// yaw is the robot's turn in turns; keep neighbouring stops close so it turns the short way. spec is HTML.
export const robotStops: RobotStop[] = [
  {
    part: null,
    label: 'Maver X4',
    title: 'Hexfellow Maver X4',
    body: 'A wheeled, two-armed mobile manipulator from Gradient Robotics: a base, a lift and two arms.',
    spec: '3 + 1 + 14 = 18 DOF',
    yaw: 0,
    distance: 1,
  },
  {
    part: 'base',
    label: 'Base',
    title: 'Omnidirectional base',
    body: 'Four steered wheels drive it in any direction and turn it in place. It reports its pose from wheel odometry.',
    spec: '3 DOF: <i>v<sub>x</sub></i>, <i>v<sub>y</sub></i>, <i>ω<sub>z</sub></i>',
    yaw: 0.1,
    distance: 0.85,
  },
  {
    part: 'lift',
    label: 'Lift',
    title: 'Vertical lift',
    body: 'A vertical rail that carries the torso and both shoulders. Its range is 0 to 0.422 m.',
    spec: '1 DOF: <i>v<sub>z</sub></i>',
    yaw: 0.16,
    distance: 0.9,
  },
  {
    part: 'head_camera',
    label: 'Head camera',
    title: 'ZED 2i head camera',
    body: 'A stereo camera looking down over the table. We use its left image, with our own calibration.',
    spec: '1920 × 1080',
    tone: 'green',
    yaw: 0.04,
    distance: 0.55,
  },
  {
    part: 'arm_right',
    label: 'Right arm',
    title: 'Wiping arm',
    body: 'Seven joints from shoulder to wrist, each under impedance control. The extra joint lets the elbow move while the hand stays put.',
    spec: '7 DOF: <i>ω</i><sub>1</sub>, <i>ω</i><sub>2</sub>, <i>ω</i><sub>3</sub>, <i>ω</i><sub>4</sub>, <i>ω</i><sub>5</sub>, <i>ω</i><sub>6</sub>, <i>ω</i><sub>7</sub>',
    yaw: 0.16,
    distance: 0.8,
  },
  {
    part: 'gripper_right,gripper_left',
    focus: 'gripper_right',
    label: 'End effector',
    title: 'End effector',
    body: 'Gradient fitted its UMI grippers in place of the original GP80s. We taped our own eraser on the end.',
    yaw: 0.1,
    distance: 0.42,
  },
  {
    part: 'arm_left',
    label: 'Left arm',
    title: 'Assisting arm',
    body: 'A second 7-DOF arm, mirroring the first. It picks up objects on the table.',
    spec: '7 DOF: <i>ω</i><sub>1</sub>, <i>ω</i><sub>2</sub>, <i>ω</i><sub>3</sub>, <i>ω</i><sub>4</sub>, <i>ω</i><sub>5</sub>, <i>ω</i><sub>6</sub>, <i>ω</i><sub>7</sub>',
    yaw: -0.18,
    distance: 0.8,
  },
  {
    part: null,
    label: 'All together',
    title: 'All of it together',
    body: 'These degrees of freedom let the hands reach far past arm\u2019s length. In simulation we also hold the elbow down while wiping, covered below.',
    spec: '17 DOF solved at 100 Hz',
    yaw: 0,
    distance: 1,
  },
];
