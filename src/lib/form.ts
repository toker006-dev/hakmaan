/** Why a form cannot be sent yet, in Lao. The browser's own messages follow the language of the phone. Use with `noValidate`. */
export const problem = (form: HTMLFormElement) =>
  form.checkValidity()
    ? ''
    : form.querySelector('input[type=email]:invalid')
      ? 'ກະລຸນາໃສ່ອີເມວໃຫ້ຖືກຕ້ອງ'
      : form.querySelector('input:invalid[minlength]')
        ? 'ລະຫັດຜ່ານຕ້ອງມີ 8 ຕົວຂຶ້ນໄປ'
        : 'ກະລຸນາໃສ່ຂໍ້ມູນໃຫ້ຄົບ';
