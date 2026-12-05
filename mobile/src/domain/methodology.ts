// Reference ranges describe clinical scoliometer screening literature, not
// validation of this app or a conversion from phone tilt to a Cobb angle.
export const methodologySections = [
  {
    title: "What we record",
    body: "SpineTest records 2D photo landmarks and phone-inclinometer trunk rotation (ATR) at the thoracic and lumbar regions. The takeaway uses the larger absolute recorded rotation: below 5°, 5° to below 7°, or 7° and above.",
  },
  {
    title: "Why 5° and 7°?",
    body: "These are screening reference ranges from adolescent clinical scoliometer literature. Bunnell studied a 7° referral criterion; SOSORT discusses 5° and 7°. AAFP explains the sensitivity and specificity trade-off. They are not diagnostic cutoffs or proof that care is unnecessary.",
  },
  {
    title: "Home measurement limits",
    body: "Phone sensors, calibration, placement, body position and photo marking affect readings. This app has not been clinically validated as a screening tool. It cannot diagnose or rule out scoliosis, estimate a Cobb angle, or replace a clinician’s examination. Consult a clinician for pain, posture concerns or changes, regardless of the recorded values.",
  },
] as const;

export const methodologySources = [
  {
    title: "Bunnell WP · Spine, 1993;18:1572–1580",
    detail: "Outcome of spinal screening · 7° ATR referral criterion",
    url: "https://pubmed.ncbi.nlm.nih.gov/8235833/",
  },
  {
    title: "AAFP · American Family Physician, 2020;101:19–23",
    detail: "Adolescent idiopathic scoliosis: common questions and answers · 5°/7° trade-off",
    url: "https://www.aafp.org/pubs/afp/issues/2020/0101/p19.html",
  },
  {
    title: "Negrini et al. · Scoliosis and Spinal Disorders, 2018;13:3",
    detail: "2016 SOSORT guidelines · 5° and 7° screening referral references",
    url: "https://doi.org/10.1186/s13013-017-0145-8",
  },
] as const;
