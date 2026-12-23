/** Who answers for the site and where they are reached, as both documents publish it. */
export const MAINTAINER = "Beto Frega";
export const EMAIL = "contato@frega.dev";
/** Day of the last change to either document. */
export const UPDATED = new Date("2026-12-23T12:00:00-03:00");

export const ContactLink = () => <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;
