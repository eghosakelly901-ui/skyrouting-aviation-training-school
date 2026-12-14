# SkyRouting ID card PDF templates

The ID card PDF generator requires these two approved two-page source PDFs in this folder:

- `SkyRouting_Student_ID.pdf`
- `SkyRouting_Staff_ID.pdf`

Copy the original school artwork PDFs into this folder with those exact file names. The first page is the card front; the second page is the reverse with the school's terms and conditions.

At print time the backend:
- preserves the original two-page school artwork;
- removes fillable-field JavaScript and PDF widgets from the generated copy;
- inserts the registered person's photo and card details;
- covers the sample QR image and inserts a unique, versioned QR code;
- keeps the reverse page and its terms and conditions.

Do not commit completed cards, passport photographs or real student/staff records. Only the blank approved templates belong here.
